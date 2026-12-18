import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";
import { MANAGER_ROLES } from "../middleware/auth";
import type { AuthUser } from "../middleware/auth";
import { nextInvoiceNumber } from "../lib/invoicing";
import { paidFields, unpaidFields } from "../lib/commission";
import { audit, customerScope, recomputeCustomer } from "../lib/crm";
import { HttpError, InvoiceCreateInput, InvoiceListQuery, InvoiceStatusValue } from "../utility/types";
import { MAX_AMOUNT, round2 } from "../utility/constance";


/** An invoice is visible when its customer is inside the user's scope (and not deleted). */
async function loadInvoice(user: AuthUser, id: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id, tenantId: user.tenantId!, customer: await customerScope(user) },
    include: { customer: { select: { id: true, fullName: true, assignedAgentId: true } } }
  });
  if (!invoice) throw new HttpError(404, "Not found");
  return invoice;
}

/** Invoices that came from the accounting system are read-only here: it is the source of truth. */
function assertEditable(invoice: { externalId: string | null }) {
  if (invoice.externalId) throw new HttpError(409, "This invoice is managed by your accounting system");
}

export async function listInvoices(user: AuthUser, q: InvoiceListQuery) {
  const where: Prisma.InvoiceWhereInput = {
    tenantId: user.tenantId!,
    customer: await customerScope(user),
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(q.status ? { status: q.status } : {}),
    ...(q.q
      ? {
          OR: [
            { number: { contains: q.q, mode: "insensitive" as const } },
            { customer: { fullName: { contains: q.q, mode: "insensitive" as const } } }
          ]
        }
      : {})
  };
  const [items, total] = await Promise.all([
    prisma.invoice.findMany({
      where,
      include: { customer: { select: { id: true, fullName: true } } },
      orderBy: { issuedAt: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize
    }),
    prisma.invoice.count({ where })
  ]);
  return { items, total, page: q.page, pageSize: q.pageSize };
}

export function getInvoice(user: AuthUser, id: string) {
  return loadInvoice(user, id);
}

export async function createInvoice(user: AuthUser, body: InvoiceCreateInput) {
  const tenantId = user.tenantId!;

  // PAID changes tier / commissions, so only managers and admins may mark money as received
  if (user.role === "AGENT" && body.status === "PAID") {
    throw new HttpError(403, "Only managers can create a paid invoice");
  }

  const customer = await prisma.customer.findFirst({
    where: { ...(await customerScope(user)), id: body.customerId },
    select: { id: true, assignedAgentId: true }
  });
  if (!customer) throw new HttpError(404, "Customer not found");

  // round every line, then the total: avoids 0.1 + 0.2 style float noise
  const items = body.items.map((i) => ({ ...i, total: round2(i.qty * i.price) }));
  const amount = round2(items.reduce((sum, i) => sum + i.total, 0));
  if (amount <= 0) throw new HttpError(400, "Invoice total must be greater than zero");
  if (amount > MAX_AMOUNT) throw new HttpError(400, "Invoice total is too large");

  const invoice = await prisma.$transaction(async (tx) => {
    const number = await nextInvoiceNumber(tx, tenantId); // atomic per-company counter
    const paid = body.status === "PAID" ? await paidFields(tx, { amount, soldById: null }, customer.assignedAgentId) : {};
    const created = await tx.invoice.create({
      data: { tenantId, customerId: customer.id, number, amount, status: body.status, items, ...paid }
    });
    await tx.activity.create({
      data: {
        tenantId,
        customerId: customer.id,
        userId: user.id,
        type: "SYSTEM",
        content: `Invoice ${created.number} created (${body.status}, ${amount})`
      }
    });
    return created;
  });

  await recomputeCustomer(customer.id);
  return invoice;
}

/** Agents: DRAFT -> SENT only. Managers/admins: any status. Accounting-managed invoices: never. */
export async function changeInvoiceStatus(user: AuthUser, id: string, status: InvoiceStatusValue) {
  const invoice = await loadInvoice(user, id);
  assertEditable(invoice);
  if (status === invoice.status) return invoice;

  const isManager = MANAGER_ROLES.includes(user.role);
  if (!isManager && !(invoice.status === "DRAFT" && status === "SENT")) {
    throw new HttpError(403, "Only managers can change this invoice status");
  }

  const updated = await prisma.$transaction(async (tx) => {
    // becoming PAID snapshots seller + rate + commission; leaving PAID removes the commission
    const money = status === "PAID"
      ? await paidFields(tx, { amount: invoice.amount, soldById: invoice.soldById }, invoice.customer.assignedAgentId)
      : invoice.status === "PAID"
        ? unpaidFields
        : {};
    const u = await tx.invoice.update({ where: { id: invoice.id }, data: { status, ...money } });
    await tx.activity.create({
      data: {
        tenantId: invoice.tenantId,
        customerId: invoice.customerId,
        userId: user.id,
        type: "SYSTEM",
        content: `Invoice ${invoice.number}: ${invoice.status} -> ${status}`
      }
    });
    return u;
  });
  await recomputeCustomer(invoice.customerId);
  await audit(user, "invoice.status", "invoice", invoice.id, { from: invoice.status, to: status });
  return updated;
}

/** Drafts only: sent/paid invoices are financial records and are never deleted from the CRM. */
export async function deleteInvoice(user: AuthUser, id: string) {
  const invoice = await loadInvoice(user, id);
  assertEditable(invoice);
  if (invoice.status !== "DRAFT") throw new HttpError(409, "Only draft invoices can be deleted");

  await prisma.$transaction([
    prisma.invoice.delete({ where: { id: invoice.id } }),
    prisma.activity.create({
      data: {
        tenantId: invoice.tenantId,
        customerId: invoice.customerId,
        userId: user.id,
        type: "SYSTEM",
        content: `Draft invoice ${invoice.number} deleted`
      }
    })
  ]);
  await audit(user, "invoice.delete", "invoice", invoice.id, { number: invoice.number });
  return { ok: true };
}
