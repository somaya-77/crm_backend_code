import { prisma } from "../lib/prisma";
import { withStaleInfo } from "../lib/deals";
import { monthKey } from "../utility/constance";
import type { AuthUser } from "../middleware/auth";
import { COUNTED_INVOICE_STATUSES, customerScope, dealScope, taskScope, visibleOwnerIds } from "../lib/crm";


export async function getDashboardData(user: AuthUser) {
  const tenantId = user.tenantId!;
  const owners = await visibleOwnerIds(user); // computed once, reused by every scope

  const [customerWhere, dealWhere, taskWhere] = await Promise.all([
    customerScope(user, {}, owners),
    dealScope(user, owners),
    taskScope(user, owners)
  ]);

  const now = new Date();
  const since = new Date(now.getFullYear(), now.getMonth() - 5, 1); // first day, 5 months back
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [customers, newCustomers, tiers, revenueAgg, invoices, dealGroups, stages, tasksOpen, tasksOverdue, messagesSent, openDeals] =
    await Promise.all([
      prisma.customer.count({ where: customerWhere }),
      prisma.customer.count({ where: { ...customerWhere, createdAt: { gte: monthStart } } }),
      prisma.customer.groupBy({ by: ["tier"], where: customerWhere, _count: { _all: true } }),
      prisma.customer.aggregate({ where: customerWhere, _sum: { totalPurchases: true } }),
      prisma.invoice.findMany({
        where: { tenantId, status: { in: COUNTED_INVOICE_STATUSES }, issuedAt: { gte: since }, customer: customerWhere },
        select: { amount: true, issuedAt: true }
      }),
      prisma.deal.groupBy({ by: ["stageId"], where: dealWhere, _count: { _all: true }, _sum: { value: true } }),
      prisma.pipelineStage.findMany({ where: { tenantId }, orderBy: { order: "asc" } }),
      prisma.task.count({ where: { ...taskWhere, done: false } }),
      prisma.task.count({ where: { ...taskWhere, done: false, dueAt: { lt: now } } }),
      prisma.message.count({
        where: { tenantId, status: "SENT", ...(owners ? { customer: { assignedAgentId: { in: owners } } } : {}) }
      }),
      prisma.deal.findMany({
        where: { ...dealWhere, stage: { isWon: false, isLost: false } },
        select: {
          id: true,
          title: true,
          customerId: true,
          stageChangedAt: true,
          stage: { select: { isWon: true, isLost: true, staleAfterDays: true } },
          customer: { select: { fullName: true } }
        },
        take: 2000
      })
    ]);

  // revenue per month (last 6 months, zero-filled)
  const months: { month: string; revenue: number }[] = [];
  for (let i = 0; i < 6; i++) {
    months.push({ month: monthKey(new Date(since.getFullYear(), since.getMonth() + i, 1)), revenue: 0 });
  }
  for (const inv of invoices) {
    const m = months.find((x) => x.month === monthKey(inv.issuedAt));
    if (m) m.revenue += Number(inv.amount);
  }

  // pipeline
  const byStage = new Map(dealGroups.map((g) => [g.stageId, g]));
  const pipeline = stages.map((s) => {
    const g = byStage.get(s.id);
    return { id: s.id, name: s.name, nameAr: s.nameAr, color: s.color, count: g?._count._all ?? 0, value: Number(g?._sum.value ?? 0) };
  });
  const countOf = (flag: "isWon" | "isLost") =>
    stages.filter((s) => s[flag]).reduce((a, s) => a + (byStage.get(s.id)?._count._all ?? 0), 0);
  const wonCount = countOf("isWon");
  const lostCount = countOf("isLost");
  const totalDeals = dealGroups.reduce((a, g) => a + g._count._all, 0);
  const conversionRate = wonCount + lostCount ? Math.round((wonCount / (wonCount + lostCount)) * 100) : 0;

  // forgotten deals
  const stale = (await withStaleInfo(tenantId, openDeals)).filter((d) => d.isStale);
  const topStaleDeals = [...stale]
    .sort((a, b) => b.daysInStage - a.daysInStage)
    .slice(0, 5)
    .map((d) => ({ id: d.id, title: d.title, customer: d.customer.fullName, daysInStage: d.daysInStage, daysSinceContact: d.daysSinceContact }));

  // top agents by won value
  const wonIds = stages.filter((s) => s.isWon).map((s) => s.id);
  const wonByOwner = wonIds.length
    ? await prisma.deal.groupBy({
        by: ["ownerId"],
        where: { ...dealWhere, stageId: { in: wonIds }, ownerId: { not: null } },
        _count: { _all: true },
        _sum: { value: true },
        orderBy: { _sum: { value: "desc" } },
        take: 5
      })
    : [];
  const ownerIds = wonByOwner.map((w) => w.ownerId).filter((x): x is string => !!x);
  const ownerRows = ownerIds.length
    ? await prisma.user.findMany({ where: { id: { in: ownerIds }, tenantId }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(ownerRows.map((u) => [u.id, u.name]));

  return {
    totals: {
      customers,
      newCustomers,
      vip: tiers.find((t) => t.tier === "VIP")?._count._all ?? 0,
      revenue: Number(revenueAgg._sum.totalPurchases ?? 0),
      openDeals: totalDeals - wonCount - lostCount,
      tasksOpen,
      tasksOverdue,
      messagesSent,
      conversionRate,
      staleDeals: stale.length
    },
    tiers: ["VIP", "NORMAL", "LOW"].map((t) => ({ tier: t, count: tiers.find((x) => x.tier === t)?._count._all ?? 0 })),
    revenueByMonth: months,
    pipeline,
    topStaleDeals,
    topAgents: wonByOwner.map((w) => ({
      name: nameOf.get(w.ownerId!) ?? "—",
      value: Number(w._sum.value ?? 0),
      deals: w._count._all
    }))
  };
}
