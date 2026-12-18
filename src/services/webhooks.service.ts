import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { HttpError, InvoiceWebhookPayload } from "../utility/types";
import { createHash, timingSafeEqual } from "node:crypto";
import { assertLimit, isUniqueViolation, recomputeCustomer } from "../lib/crm";
import { paidFields, recomputedCommission, unpaidFields } from "../lib/commission";

/** Constant-time comparison (hashing first makes both buffers the same length). */
function safeEqual(received: unknown, expected: string) {
  if (typeof received !== "string") return false;
  const a = createHash("sha256").update(received).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/** Optional per-company default owner for customers created by the webhook: tenant.settings.defaultAssigneeId */
async function defaultAssigneeId(tenant: { id: string; settings: unknown }) {
  const id = (tenant.settings as { defaultAssigneeId?: string } | null)?.defaultAssigneeId;
  if (!id) return null;
  const u = await prisma.user.findFirst({ where: { id, tenantId: tenant.id, isActive: true }, select: { id: true } });
  return u?.id ?? null;
}

/** Checks slug + secret + subscription. Returns the tenant, or throws. */
export async function authenticateWebhook(slug: string, secretHeader: unknown) {
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant || !safeEqual(secretHeader, tenant.webhookSecret)) {
    throw new HttpError(401, "Invalid webhook credentials");
  }
  if (tenant.status !== "ACTIVE") throw new HttpError(403, "Subscription suspended");
  if (tenant.subscriptionEndsAt && tenant.subscriptionEndsAt < new Date()) {
    throw new HttpError(403, "Subscription expired");
  }
  return tenant;
}

/** Idempotent: the same invoice can be delivered many times safely. */
export async function receiveInvoice(tenant: NonNullable<Awaited<ReturnType<typeof prisma.tenant.findUnique>>>, body: InvoiceWebhookPayload) {
  const tenantId = tenant.id;

  // Lookup INCLUDES soft-deleted rows on purpose: unique constraints still apply to them.
  let customer =
    (await prisma.customer.findFirst({ where: { tenantId, externalId: body.externalCustomerId } })) ??
    (await prisma.customer.findFirst({ where: { tenantId, phone: body.customerPhone } }));

  if (customer?.externalId && customer.externalId !== body.externalCustomerId) {
    throw new HttpError(409, "This phone number belongs to a different customer in the CRM");
  }

  if (customer) {
    const before = customer;
    const restoring = before.deletedAt !== null;
    if (restoring) await assertLimit(tenantId, "customers");
    customer = await prisma.customer.update({
      where: { id: before.id },
      data: {
        externalId: body.externalCustomerId,
        // CRM edits win: only fill the email if it was empty, never overwrite the name
        ...(!before.email && body.customerEmail ? { email: body.customerEmail } : {}),
        ...(restoring ? { deletedAt: null, deletedById: null } : {})
      }
    });
    if (restoring) {
      await prisma.activity.create({
        data: { tenantId, customerId: before.id, type: "SYSTEM", content: "Customer restored automatically (new invoice received)" }
      });
    }
  } else {
    await assertLimit(tenantId, "customers");
    const assignedAgentId = await defaultAssigneeId(tenant);
    try {
      customer = await prisma.customer.create({
        data: {
          tenantId,
          externalId: body.externalCustomerId,
          fullName: body.customerName,
          phone: body.customerPhone,
          email: body.customerEmail || null,
          assignedAgentId
        }
      });
      await prisma.activity.create({
        data: { tenantId, customerId: customer.id, type: "SYSTEM", content: "Customer created from the invoicing system" }
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
      // a concurrent delivery created it first
      customer = await prisma.customer.findFirst({ where: { tenantId, externalId: body.externalCustomerId } });
      if (!customer) throw e;
    }
  }

  const number = body.invoiceNumber || body.invoiceExternalId;
  const data = {
    customerId: customer.id,
    amount: body.amount,
    number,
    status: body.status,
    ...(body.issuedAt ? { issuedAt: body.issuedAt } : {})
  };

  // only log the timeline entry the FIRST time we see this invoice (re-deliveries stay silent)
  const already = await prisma.invoice.findUnique({
    where: { tenantId_externalId: { tenantId, externalId: body.invoiceExternalId } },
    select: { id: true, customerId: true, status: true, amount: true, soldById: true, commissionRate: true }
  });

  // commission: written when the invoice BECOMES paid, removed when it stops being paid
  const wasPaid = already?.status === "PAID";
  const isPaid = body.status === "PAID";
  const commission = !wasPaid && isPaid
    ? await paidFields(prisma, { amount: body.amount, soldById: already?.soldById ?? null }, customer.assignedAgentId)
    : wasPaid && !isPaid
      ? unpaidFields
      : wasPaid && isPaid && Number(already!.amount) !== body.amount
        ? { commissionAmount: recomputedCommission(body.amount, already!.commissionRate) }
        : {};

  await prisma.invoice.upsert({
    where: { tenantId_externalId: { tenantId, externalId: body.invoiceExternalId } },
    update: { ...data, ...commission },
    create: { ...data, ...commission, tenantId, externalId: body.invoiceExternalId }
  });
  if (!already) {
    await prisma.activity.create({
      data: {
        tenantId,
        customerId: customer.id,
        type: "SYSTEM",
        content: `Invoice ${number} received from the invoicing system (${body.status}, ${body.amount})`
      }
    });
  }

  // the accounting system re-assigned an existing invoice to another customer: the OLD one must be recalculated too
  if (already && already.customerId !== customer.id) await recomputeCustomer(already.customerId);
  await recomputeCustomer(customer.id);
  const updated = await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } });
  return { ok: true, customerId: updated.id, tier: updated.tier, totalPurchases: updated.totalPurchases };
}
