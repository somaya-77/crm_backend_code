import type { Prisma } from "@prisma/client";
import { round2 } from "../utility/constance";

/**
 * Commission rules (decided once, applied everywhere):
 *  - base = money actually COLLECTED: only PAID invoices earn commission
 *  - seller = the customer's assigned agent AT THE MOMENT the invoice becomes paid (reassigning the
 *    customer later never moves old commissions)
 *  - rate = the seller's commissionRate AT THAT MOMENT, stored on the invoice (changing a rate later
 *    never rewrites history)
 *  - an invoice that leaves PAID (refund / mistake) loses its commission automatically
 */
export async function paidFields(
  db: Pick<Prisma.TransactionClient, "user">,
  invoice: { amount: Prisma.Decimal | number | string; soldById: string | null },
  customerAgentId: string | null
) {
  const soldById = invoice.soldById ?? customerAgentId;
  let rate = 0;
  if (soldById) {
    const u = await db.user.findUnique({ where: { id: soldById }, select: { commissionRate: true } });
    rate = Number(u?.commissionRate ?? 0);
  }
  return {
    paidAt: new Date(),
    soldById,
    commissionRate: soldById ? rate : null,
    commissionAmount: soldById ? round2((Number(invoice.amount) * rate) / 100) : null
  };
}

/** Fields to write when an invoice stops being PAID. soldById is kept (who sold it is still true). */
export const unpaidFields = { paidAt: null, commissionRate: null, commissionAmount: null };

/** Same invoice, same seller and rate, but the amount changed while PAID. */
export function recomputedCommission(amount: Prisma.Decimal | number | string, rate: Prisma.Decimal | number | string | null) {
  return rate == null ? null : round2((Number(amount) * Number(rate)) / 100);
}
