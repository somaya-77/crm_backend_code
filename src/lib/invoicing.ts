import type { Prisma } from "@prisma/client";
import { MAX_AMOUNT, round2 } from "../utility/constance";

/** Atomic per-company counter: no duplicate numbers under concurrency, never reused after deletes. */
export async function nextInvoiceNumber(tx: Prisma.TransactionClient, tenantId: string): Promise<string> {
  const seq = await tx.tenant.update({
    where: { id: tenantId },
    data: { invoiceSeq: { increment: 1 } },
    select: { invoiceSeq: true }
  });
  return `INV-${String(seq.invoiceSeq).padStart(5, "0")}`;
}

/**
 * When a deal enters a Won stage and the company enabled `autoInvoiceOnWin`, create ONE draft invoice
 * (customer + deal value). Returns the invoice number, or null when nothing was created:
 * setting off, value <= 0, or the deal already has its invoice (re-winning never duplicates it).
 * A draft is NOT counted in totalPurchases / tier: that happens when someone marks it SENT or PAID.
 */
export async function createDraftInvoiceForWonDeal(
  tx: Prisma.TransactionClient,
  deal: { id: string; tenantId: string; customerId: string; title: string; value: Prisma.Decimal | number | string },
  userId: string
): Promise<string | null> {
  const tenant = await tx.tenant.findUnique({ where: { id: deal.tenantId }, select: { autoInvoiceOnWin: true } });
  if (!tenant?.autoInvoiceOnWin) return null;

  const amount = round2(Number(deal.value));
  if (!(amount > 0) || amount > MAX_AMOUNT) return null;
  if (await tx.invoice.findUnique({ where: { dealId: deal.id }, select: { id: true } })) return null;

  const number = await nextInvoiceNumber(tx, deal.tenantId);
  await tx.invoice.create({
    data: {
      tenantId: deal.tenantId,
      customerId: deal.customerId,
      dealId: deal.id,
      number,
      amount,
      status: "DRAFT",
      items: [{ description: deal.title, qty: 1, price: amount, total: amount }]
    }
  });
  await tx.activity.create({
    data: {
      tenantId: deal.tenantId,
      customerId: deal.customerId,
      userId,
      type: "SYSTEM",
      content: `Draft invoice ${number} created automatically for won deal "${deal.title}"`
    }
  });
  return number;
}
