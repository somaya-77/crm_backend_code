import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { visibleOwnerIds } from "../lib/crm";
import type { AuthUser } from "../middleware/auth";
import { HttpError } from "../utility/types";

// Rules (see lib/commission.ts): only PAID invoices earn commission, the seller and the rate are snapshotted
// when the invoice becomes paid, and the month is the month it was PAID in.
// Visibility: agent = himself, manager = himself + team, company admin = everyone.

/** Month boundaries use the server time zone (the company has no time zone setting yet). */
function monthRange(month?: string) {
  const now = new Date();
  const y = month ? Number(month.slice(0, 4)) : now.getFullYear();
  const m = month ? Number(month.slice(5, 7)) - 1 : now.getMonth();
  return { month: `${y}-${String(m + 1).padStart(2, "0")}`, from: new Date(y, m, 1), to: new Date(y, m + 1, 1) };
}

/** Summary per seller for a month. */
export async function getSummary(user: AuthUser, month?: string) {
  const tenantId = user.tenantId!;
  const range = monthRange(month);
  const owners = await visibleOwnerIds(user);

  const groups = await prisma.invoice.groupBy({
    by: ["soldById"],
    where: {
      tenantId,
      status: "PAID",
      paidAt: { gte: range.from, lt: range.to },
      soldById: owners ? { in: owners } : { not: null }
    },
    _count: { _all: true },
    _sum: { amount: true, commissionAmount: true }
  });
  const byUser = new Map(groups.map((g) => [g.soldById, g]));

  // everyone the caller may see (so sellers with no sales show as 0) + anyone who sold (even if deactivated since)
  const visible = await prisma.user.findMany({
    where: { tenantId, isActive: true, role: { in: ["AGENT", "MANAGER"] }, ...(owners ? { id: { in: owners } } : {}) },
    select: { id: true }
  });
  const ids = [...new Set([...visible.map((u) => u.id), ...groups.map((g) => g.soldById).filter((x): x is string => !!x)])];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, name: true, commissionRate: true } })
    : [];

  const rows = users
    .map((u) => {
      const g = byUser.get(u.id);
      return {
        userId: u.id,
        name: u.name,
        commissionRate: Number(u.commissionRate), // CURRENT rate; every invoice keeps the rate it was paid with
        invoices: g?._count._all ?? 0,
        collected: Number(g?._sum.amount ?? 0),
        commission: Number(g?._sum.commissionAmount ?? 0)
      };
    })
    .sort((a, b) => b.commission - a.commission || b.collected - a.collected);

  return {
    month: range.month,
    rows,
    totals: {
      invoices: rows.reduce((a, x) => a + x.invoices, 0),
      collected: rows.reduce((a, x) => a + x.collected, 0),
      commission: rows.reduce((a, x) => a + x.commission, 0)
    }
  };
}

/** The invoices behind one seller's number. */
export async function getSellerInvoices(user: AuthUser, sellerId: string, month?: string) {
  const owners = await visibleOwnerIds(user);
  if (owners && !owners.includes(sellerId)) throw new HttpError(404, "Not found");
  const range = monthRange(month);

  const items = await prisma.invoice.findMany({
    where: {
      tenantId: user.tenantId!,
      soldById: sellerId,
      status: "PAID",
      paidAt: { gte: range.from, lt: range.to }
    },
    select: {
      id: true,
      number: true,
      amount: true,
      paidAt: true,
      commissionRate: true,
      commissionAmount: true,
      customer: { select: { id: true, fullName: true } }
    },
    orderBy: { paidAt: "desc" },
    take: 500
  });
  return {
    month: range.month,
    items,
    totals: {
      collected: items.reduce((a, i) => a + Number(i.amount), 0),
      commission: items.reduce((a, i) => a + Number(i.commissionAmount ?? 0), 0)
    }
  };
}
