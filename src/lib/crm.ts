import { z } from "zod";
import type { AuthUser } from "../middleware/auth";
import { Prisma, Tier } from "@prisma/client";
import { prisma } from "./prisma";
import { COUNTED_INVOICE_STATUSES } from "../utility/constance";
import { HttpError } from "../utility/types";

/**
 * BUSINESS RULE in ONE place: which invoices count as "purchases"
 * (totalPurchases, tier, revenue on the dashboard). DRAFT never counts.
 * Change to ["PAID"] if you want to classify customers by money actually collected.
 */



/** Tier from lifetime purchases, using the tenant's own thresholds. */
export function classify(total: number, t: { vipThreshold: unknown; normalThreshold: unknown }): Tier {
  if (total >= Number(t.vipThreshold)) return "VIP";
  if (total >= Number(t.normalThreshold)) return "NORMAL";
  return "LOW";
}

/**
 * Simple 0-100 lead score:
 *  tier (VIP 50 / NORMAL 30 / LOW 10) + invoices (5 each, max 30) + email (10) + company (10)
 */
export function leadScore(c: { tier: Tier; invoiceCount: number; email?: string | null; company?: string | null }) {
  const base = c.tier === "VIP" ? 50 : c.tier === "NORMAL" ? 30 : 10;
  return Math.min(100, base + Math.min(c.invoiceCount * 5, 30) + (c.email ? 10 : 0) + (c.company ? 10 : 0));
}

// ---------------------------------------------------------------------------
// Visibility (who sees what)
// ---------------------------------------------------------------------------

/**
 * null = sees everything in the tenant (company admin).
 * Otherwise the list of user ids whose records are visible:
 *  - AGENT   -> only himself
 *  - MANAGER -> himself + his direct team (active or not, so a deactivated agent's customers don't vanish)
 */
export async function visibleOwnerIds(user: AuthUser): Promise<string[] | null> {
  if (!user.tenantId) throw new HttpError(403, "Tenant account required");
  if (user.role === "COMPANY_ADMIN") return null;
  if (user.role === "AGENT") return [user.id];
  const team = await prisma.user.findMany({
    where: { managerId: user.id, tenantId: user.tenantId },
    select: { id: true }
  });
  return [user.id, ...team.map((m) => m.id)];
}

/** `owners` can be passed when the caller already computed it (avoids repeated queries). */
async function resolveOwners(user: AuthUser, owners?: string[] | null) {
  return owners === undefined ? visibleOwnerIds(user) : owners;
}

/** Customers the user may see. `trash: true` = only soft-deleted ones. */
export async function customerScope(
  user: AuthUser,
  opts: { trash?: boolean } = {},
  owners?: string[] | null
): Promise<Prisma.CustomerWhereInput> {
  const o = await resolveOwners(user, owners);
  return {
    tenantId: user.tenantId!,
    deletedAt: opts.trash ? { not: null } : null,
    ...(o ? { assignedAgentId: { in: o } } : {})
  };
}

/** A deal is visible if you own it OR you are responsible for its customer. Deals of deleted customers are hidden. */
export async function dealScope(user: AuthUser, owners?: string[] | null): Promise<Prisma.DealWhereInput> {
  const o = await resolveOwners(user, owners);
  return {
    tenantId: user.tenantId!,
    customer: { deletedAt: null },
    ...(o ? { OR: [{ ownerId: { in: o } }, { customer: { assignedAgentId: { in: o } } }] } : {})
  };
}

/** A task is visible if assigned to someone in your scope OR belongs to a customer in your scope. */
export async function taskScope(user: AuthUser, owners?: string[] | null): Promise<Prisma.TaskWhereInput> {
  const o = await resolveOwners(user, owners);
  const and: Prisma.TaskWhereInput[] = [{ OR: [{ customerId: null }, { customer: { deletedAt: null } }] }];
  if (o) and.push({ OR: [{ assigneeId: { in: o } }, { customer: { assignedAgentId: { in: o } } }] });
  return { tenantId: user.tenantId!, AND: and };
}

/** Throws unless `agentId` is an active user the current user is allowed to assign records to. */
export async function assertAssignable(user: AuthUser, agentId: string | null | undefined) {
  if (!agentId) return;
  const owners = await visibleOwnerIds(user);
  const target = await prisma.user.findFirst({
    where: {
      id: agentId,
      tenantId: user.tenantId!,
      isActive: true,
      ...(owners ? { id: { in: owners } } : {})
    },
    select: { id: true }
  });
  if (!target) throw new HttpError(400, "Invalid agent");
}

// ---------------------------------------------------------------------------
// Customer totals
// ---------------------------------------------------------------------------

export async function recomputeCustomer(customerId: string) {
  const c = await prisma.customer.findUnique({ where: { id: customerId }, include: { tenant: true } });
  if (!c) return;
  const agg = await prisma.invoice.aggregate({
    where: { tenantId: c.tenantId, customerId, status: { in: COUNTED_INVOICE_STATUSES } },
    _sum: { amount: true },
    _count: true
  });
  const total = Number(c.openingBalance) + Number(agg._sum.amount ?? 0);
  const tier = classify(total, c.tenant);
  await prisma.customer.update({
    where: { id: customerId },
    data: {
      totalPurchases: total,
      invoiceCount: agg._count,
      tier,
      leadScore: leadScore({ tier, invoiceCount: agg._count, email: c.email, company: c.company })
    }
  });
}

/**
 * Enforces plan limits (users / customers). `adding` = how many records are about to be created.
 * Soft-deleted customers do NOT count (restoring one re-checks the limit).
 * NOTE: not race-proof under heavy concurrency; for strict enforcement wrap check + create in a transaction with a lock.
 */
export async function assertLimit(tenantId: string, kind: "users" | "customers", adding = 1) {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
  if (!tenant) throw new HttpError(404, "Tenant not found");
  const max = kind === "users" ? tenant.plan.maxUsers : tenant.plan.maxCustomers;
  if (max == null) return;
  const current =
    kind === "users"
      ? await prisma.user.count({ where: { tenantId, isActive: true } })
      : await prisma.customer.count({ where: { tenantId, deletedAt: null } });
  if (current + adding > max) {
    throw new HttpError(402, `Plan limit reached: ${tenant.plan.name} allows ${max} ${kind}. Upgrade your plan.`);
  }
}

export const DEFAULT_STAGES = [
  { name: "New", nameAr: "جديد", color: "#3b82f6" },
  { name: "Contacted", nameAr: "تم التواصل", color: "#8b5cf6" },
  { name: "Proposal", nameAr: "عرض سعر", color: "#f59e0b" },
  { name: "Negotiation", nameAr: "تفاوض", color: "#ec4899" },
  { name: "Won", nameAr: "تم الشراء", color: "#10b981", isWon: true },
  { name: "Lost", nameAr: "مرفوض", color: "#ef4444", isLost: true }
];

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

/** Never breaks the request: a failed audit write is logged, not thrown. */
// export async function audit(
//   user: Pick<AuthUser, "id" | "tenantId">,
//   action: string,
//   entity?: string,
//   entityId?: string,
//   meta: Prisma.InputJsonObject = {}
// ) {
//   if (!user.tenantId) return;
//   try {
//     await prisma.auditLog.create({
//       data: { tenantId: user.tenantId, userId: user.id, action, entity, entityId, meta }
//     });
//   } catch (e) {
//     console.error("audit log failed", e);
//   }
// }


const SENSITIVE_KEYS = new Set(["password", "newPassword", "currentPassword", "token", "secret"]);

function sanitizeMeta(meta: Prisma.InputJsonObject): Prisma.InputJsonObject {
  const clean: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
    clean[key] = value === undefined ? null : (value as Prisma.InputJsonValue);
  }
  return clean;
}

export async function audit(
  user: Pick<AuthUser, "id" | "tenantId">,
  action: string,
  entity?: string,
  entityId?: string,
  meta: Prisma.InputJsonObject = {},
  options: { strict?: boolean } = {}
) {
  if (!user.tenantId) return;

  const safeMeta = sanitizeMeta(meta);

  try {
    await prisma.auditLog.create({
      data: {
        tenantId: user.tenantId,
        userId: user.id,
        action,
        entity,
        entityId,
        meta: safeMeta,
      },
    });
  } catch (e) {
    console.error("audit log failed", { action, entity, entityId, error: e });
    if (options.strict) throw e;
  }
}
// ---------------------------------------------------------------------------
// Custom fields
// ---------------------------------------------------------------------------

/** Only keys defined in the tenant's CustomFieldDef are accepted, values are coerced by the field type. */
export async function validateCustomFields(
  tenantId: string,
  fields: Record<string, unknown> | undefined
): Promise<Record<string, string | number | null>> {
  const out: Record<string, string | number | null> = {};
  if (!fields || Object.keys(fields).length === 0) return out;

  const defs = await prisma.customFieldDef.findMany({ where: { tenantId } });
  const byKey = new Map(defs.map((d) => [d.key, d]));

  for (const [key, value] of Object.entries(fields)) {
    const def = byKey.get(key);
    if (!def) throw new HttpError(400, `Unknown custom field: ${key}`);
    if (value === null || value === "") {
      out[key] = null;
    } else if (def.type === "number") {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new HttpError(400, `Custom field "${def.label}" must be a number`);
      out[key] = n;
    } else if (def.type === "date") {
      const d = new Date(String(value));
      if (Number.isNaN(d.getTime())) throw new HttpError(400, `Custom field "${def.label}" must be a date`);
      out[key] = d.toISOString().slice(0, 10);
    } else {
      out[key] = String(value).slice(0, 500);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Phones
// ---------------------------------------------------------------------------

/**
 * Normalizes phones so the same number always has the same representation:
 * Arabic digits -> latin, strips spaces/dashes, +20 / 0020 / 20 -> 0XXXXXXXXXX,
 * and restores the leading zero Excel drops (1012345678 -> 01012345678).
 * Non-Egyptian international numbers are kept as +<digits>.
 */
export function normalizePhone(raw: string): string {
  let p = raw
    .trim()
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\d+]/g, "");
  if (p.startsWith("00")) p = "+" + p.slice(2);
  if (p.startsWith("+20")) p = "0" + p.slice(3);
  else if (/^20\d{10}$/.test(p)) p = "0" + p.slice(2);
  else if (/^1[0125]\d{8}$/.test(p)) p = "0" + p;
  return p;
}

/** Accepts string or number (Excel may send phones as numbers), then normalizes. */
export const phoneField = z
  .union([z.string(), z.number()])
  .transform((v) => normalizePhone(String(v)))
  .refine((p) => p.replace(/\D/g, "").length >= 8, "Invalid phone number");

export function isUniqueViolation(e: unknown) {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}
