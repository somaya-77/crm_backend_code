import { prisma } from "./prisma";
import { config } from "../config";
import { withStaleInfo } from "./deals";
import { DAY_MS, MAX_TASKS_PER_TENANT_RUN } from "../utility/constance";
import { Db } from "../utility/types";

/**
 * Creates ONE follow-up task per forgotten deal, assigned to the deal owner.
 * Safe to call repeatedly: a deal gets at most one automatic task per stale-threshold period,
 * even if the previous one was completed without logging any contact.
 */
export async function createStaleDealTasks(tenantId: string, db: Db = prisma, now: Date = new Date()): Promise<number> {
  const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { autoFollowUps: true } });
  if (!tenant?.autoFollowUps) return 0;

  const deals = await db.deal.findMany({
    where: {
      tenantId,
      stage: { isWon: false, isLost: false },
      customer: { deletedAt: null },
      owner: { isActive: true }
    },
    select: {
      id: true,
      title: true,
      customerId: true,
      ownerId: true,
      stageChangedAt: true,
      stage: { select: { isWon: true, isLost: true, staleAfterDays: true } }
    },
    take: 1000
  });

  const stale = (await withStaleInfo(tenantId, deals, db)).filter((d) => d.isStale && d.ownerId);
  if (stale.length === 0) return 0;

  // latest automatic task per deal
  const previous = await db.task.findMany({
    where: { tenantId, source: "STALE_DEAL", dealId: { in: stale.map((d) => d.id) } },
    select: { dealId: true, createdAt: true },
    orderBy: { createdAt: "desc" }
  });
  const lastAuto = new Map<string, Date>();
  for (const t of previous) if (t.dealId && !lastAuto.has(t.dealId)) lastAuto.set(t.dealId, t.createdAt);

  const due = stale
    .filter((d) => {
      const last = lastAuto.get(d.id);
      return !last || now.getTime() - last.getTime() >= d.staleThresholdDays * DAY_MS;
    })
    .slice(0, MAX_TASKS_PER_TENANT_RUN);
  if (due.length === 0) return 0;

  await db.$transaction([
    db.task.createMany({
      data: due.map((d) => ({
        tenantId,
        title: `Follow up: ${d.title}`,
        dueAt: now,
        assigneeId: d.ownerId,
        customerId: d.customerId,
        dealId: d.id,
        source: "STALE_DEAL"
      }))
    }),
    db.activity.createMany({
      data: due.map((d) => ({
        tenantId,
        customerId: d.customerId,
        type: "SYSTEM" as const,
        content: `Follow-up task created automatically: deal "${d.title}" has had no activity for ${d.staleThresholdDays}+ days`
      }))
    })
  ]);
  return due.length;
}

/** All companies with an active subscription. One company failing never stops the others. */
export async function runStaleDealJob(db: Db = prisma, now: Date = new Date()): Promise<number> {
  const tenants = await db.tenant.findMany({
    where: {
      status: "ACTIVE",
      autoFollowUps: true,
      OR: [{ subscriptionEndsAt: null }, { subscriptionEndsAt: { gt: now } }]
    },
    select: { id: true }
  });
  let created = 0;
  for (const t of tenants) {
    try {
      created += await createStaleDealTasks(t.id, db, now);
    } catch (e) {
      console.error(`stale-deals job failed for tenant ${t.id}`, e);
    }
  }
  return created;
}

/**
 * Lease: only the instance that wins this atomic UPDATE runs the job, so running several copies of
 * the API (docker replicas, rolling deploys) never duplicates work. After a run the lease is kept
 * for `minGapMs`, so the other instances' next tick does nothing.
 */
export async function withLease(name: string, leaseMs: number, minGapMs: number, fn: () => Promise<void>, db: Db = prisma): Promise<boolean> {
  await db.jobLock.createMany({ data: [{ name, lockedUntil: new Date(0) }], skipDuplicates: true });
  const now = new Date();
  const won = await db.jobLock.updateMany({
    where: { name, lockedUntil: { lt: now } },
    data: { lockedUntil: new Date(now.getTime() + leaseMs) }
  });
  if (won.count === 0) return false; // another instance has it
  try {
    await fn();
  } finally {
    await db.jobLock
      .update({ where: { name }, data: { lockedUntil: new Date(Date.now() + minGapMs) } })
      .catch(() => undefined);
  }
  return true;
}

/** Starts the background jobs. Returns a function that stops them (used on shutdown). */
export function startJobs(): () => void {
  if (!config.jobsEnabled) {
    console.log("Background jobs are disabled (JOBS_ENABLED=false)");
    return () => undefined;
  }
  const everyMs = config.jobsIntervalMinutes * 60_000;

  const tick = () => {
    withLease("stale-deals", 10 * 60_000, Math.floor(everyMs / 2), async () => {
      const n = await runStaleDealJob();
      if (n > 0) console.log(`stale-deals job: created ${n} follow-up task(s)`);
    }).catch((e) => console.error("stale-deals job failed", e));
  };

  const first = setTimeout(tick, 30_000); // shortly after boot
  const timer = setInterval(tick, everyMs);
  (first as unknown as { unref?: () => void }).unref?.();
  (timer as unknown as { unref?: () => void }).unref?.();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
