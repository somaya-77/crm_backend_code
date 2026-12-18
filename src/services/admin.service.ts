import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { createTenantWithAdmin } from "../lib/tenants";
import { newWebhookSecret } from "../utility/constance";
import { PlanInput, TenantCreateInput, TenantPatchInput } from "../utility/schema";
import { HttpError } from "../utility/types";


/** Never send provider API keys or the webhook secret to the browser, not even to the super admin. */
function publicTenant<T extends { webhookSecret?: unknown; settings?: unknown }>(t: T) {
  const { webhookSecret: _w, settings: _s, ...safe } = t;
  void _w;
  void _s;
  return safe;
}

// ---------- Plans ----------
export function listPlans() {
  return prisma.plan.findMany({ orderBy: [{ sortOrder: "asc" }, { priceMonthly: "asc" }] });
}

export function updatePlan(id: string, body: PlanInput) {
  return prisma.plan.update({ where: { id }, data: body });
}

// ---------- Stats ----------
export async function getStats() {
  const [tenants, active, users, customers] = await Promise.all([
    prisma.tenant.count(),
    prisma.tenant.count({ where: { status: "ACTIVE" } }),
    prisma.user.count({ where: { tenantId: { not: null } } }),
    prisma.customer.count({ where: { deletedAt: null } })
  ]);
  return { tenants, active, suspended: tenants - active, users, customers };
}

// ---------- Tenants ----------
export async function listTenants() {
  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      plan: true,
      _count: { select: { users: true, customers: { where: { deletedAt: null } } } }
    }
  });
  return tenants.map(publicTenant);
}

export async function createTenant(body: TenantCreateInput) {
  const plan = await prisma.plan.findUnique({ where: { id: body.planId } });
  if (!plan) throw new HttpError(400, "Invalid plan");

  const { trialDays, ...rest } = body;
  const tenant = await createTenantWithAdmin({
    ...rest,
    adminEmail: body.adminEmail.toLowerCase(),
    subscriptionEndsAt: trialDays ? new Date(Date.now() + trialDays * 86_400_000) : null
  });
  return publicTenant(tenant);
}

export async function updateTenant(id: string, body: TenantPatchInput) {
  if (body.planId && !(await prisma.plan.findUnique({ where: { id: body.planId } }))) {
    throw new HttpError(400, "Invalid plan");
  }
  const { subscriptionEndsAt, ...rest } = body;
  const updated = await prisma.tenant.update({
    where: { id },
    data: {
      ...rest,
      ...(subscriptionEndsAt !== undefined ? { subscriptionEndsAt: subscriptionEndsAt ? new Date(subscriptionEndsAt) : null } : {})
    }
  });
  return publicTenant(updated);
}

/** Returns the new secret ONCE; give it to the company to put in their invoicing system. */
export async function rotateWebhookSecret(id: string) {
  const webhookSecret = newWebhookSecret();
  await prisma.tenant.update({ where: { id }, data: { webhookSecret } });
  return { webhookSecret };
}
