import { prisma } from "./prisma";
import { computeStale } from "./stale";
import { DealLike, StaleInfo } from "../utility/types";

/**
 * Adds daysInStage / daysSinceContact / isStale / staleThresholdDays to every deal.
 * Two queries for the whole list (tenant default + last contact per customer), never one per deal.
 * The threshold is the stage's own staleAfterDays, falling back to the company default.
 */
export async function withStaleInfo<T extends DealLike>(
  tenantId: string,
  deals: T[],
  db: Pick<typeof prisma, "tenant" | "activity"> = prisma
): Promise<Array<T & StaleInfo>> {
  if (deals.length === 0) return [];
  const customerIds = [...new Set(deals.map((d) => d.customerId))];
  const [tenant, contacts] = await Promise.all([
    db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { staleDealDays: true } }),
    db.activity.groupBy({
      by: ["customerId"],
      where: { tenantId, customerId: { in: customerIds }, type: { not: "SYSTEM" } },
      _max: { createdAt: true }
    })
  ]);
  const lastContact = new Map<string, Date | null>(
    contacts.map((c): [string, Date | null] => [c.customerId, c._max.createdAt])
  );
  const now = new Date();
  return deals.map((d) => ({
    ...d,
    ...computeStale(
      {
        stageChangedAt: d.stageChangedAt,
        lastContactAt: lastContact.get(d.customerId) ?? null,
        isOpen: !d.stage.isWon && !d.stage.isLost,
        thresholdDays: d.stage.staleAfterDays ?? tenant.staleDealDays
      },
      now
    )
  }));
}
