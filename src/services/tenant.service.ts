import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";
// import { HttpError } from "../lib/http";
import { encryptSecret } from "../lib/secrets";
import { assertSafeUrl } from "../lib/messaging";
// import { newWebhookSecret } from "../lib/tenants";
import type { AuthUser } from "../middleware/auth";
import { audit, isUniqueViolation } from "../lib/crm";
import { reclassifyTenantCustomers } from "../lib/reclassify";
import { AuditLogQuery, ChannelCfg, CustomFieldInput, HttpError, StageCreateInput, StagePatchInput, TenantUpdateInput } from "../utility/types";
import { newWebhookSecret } from "../utility/constance";


// ===================== Company settings =====================

export async function getSettings(user: AuthUser) {
  const tenantId = user.tenantId!;
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
  const [users, customers] = await Promise.all([
    prisma.user.count({ where: { tenantId, isActive: true } }),
    prisma.customer.count({ where: { tenantId, deletedAt: null } })
  ]);
  const isAdmin = user.role === "COMPANY_ADMIN";
  const settings = (tenant.settings ?? {}) as { sms?: ChannelCfg; whatsapp?: ChannelCfg; defaultAssigneeId?: string };

  // explicit whitelist: nothing secret leaks by accident
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    logoUrl: tenant.logoUrl,
    status: tenant.status,
    planId: tenant.planId,
    billingCycle: tenant.billingCycle,
    subscriptionEndsAt: tenant.subscriptionEndsAt,
    vipThreshold: tenant.vipThreshold,
    normalThreshold: tenant.normalThreshold,
    staleDealDays: tenant.staleDealDays,
    autoFollowUps: tenant.autoFollowUps,
    autoInvoiceOnWin: tenant.autoInvoiceOnWin,
    defaultCountryCode: tenant.defaultCountryCode,
    createdAt: tenant.createdAt,
    plan: {
      code: tenant.plan.code,
      name: tenant.plan.name,
      maxUsers: tenant.plan.maxUsers,
      maxCustomers: tenant.plan.maxCustomers,
      whatsapp: tenant.plan.whatsapp,
      priceMonthly: tenant.plan.priceMonthly,
      priceYearly: tenant.plan.priceYearly
    },
    // secrets only visible to the company admin
    webhookSecret: isAdmin ? tenant.webhookSecret : undefined,
    settings: isAdmin
      ? {
          sms: { apiUrl: settings.sms?.apiUrl ?? "", hasKey: !!settings.sms?.apiKey },
          whatsapp: { apiUrl: settings.whatsapp?.apiUrl ?? "", hasKey: !!settings.whatsapp?.apiKey },
          defaultAssigneeId: settings.defaultAssigneeId ?? null
        }
      : undefined,
    usage: { users, customers }
  };
}

export async function updateSettings(user: AuthUser, body: TenantUpdateInput) {
  const tenantId = user.tenantId!;
  const current = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });

  // thresholds: VIP must be above NORMAL
  const vip = body.vipThreshold ?? Number(current.vipThreshold);
  const normal = body.normalThreshold ?? Number(current.normalThreshold);
  if (vip <= normal) throw new HttpError(400, "VIP threshold must be greater than the normal threshold");
  const thresholdsChanged = vip !== Number(current.vipThreshold) || normal !== Number(current.normalThreshold);

  // integrations
  const settings = { ...((current.settings ?? {}) as Record<string, unknown>) };
  for (const k of ["sms", "whatsapp"] as const) {
    const v = body[k];
    if (!v) continue;
    if (v.apiUrl === "") {
      delete settings[k];
      continue;
    }
    try {
      await assertSafeUrl(v.apiUrl); // https only, no private/internal addresses (SSRF)
    } catch (e) {
      throw new HttpError(400, `${k}: ${(e as Error).message}`);
    }
    const prev = settings[k] as ChannelCfg | undefined;
    if (!v.apiKey && !prev?.apiKey) throw new HttpError(400, `${k}: API key is required`);
    let apiKey = prev?.apiKey;
    if (v.apiKey) {
      try {
        apiKey = encryptSecret(v.apiKey);
      } catch {
        throw new HttpError(500, "Server encryption key is not configured");
      }
    }
    settings[k] = { apiUrl: v.apiUrl, apiKey };
  }

  // default owner for customers created by the invoicing webhook
  if (body.defaultAssigneeId !== undefined) {
    if (body.defaultAssigneeId === null) {
      delete settings.defaultAssigneeId;
    } else {
      const u = await prisma.user.findFirst({
        where: { id: body.defaultAssigneeId, tenantId, isActive: true },
        select: { id: true }
      });
      if (!u) throw new HttpError(400, "Invalid default assignee");
      settings.defaultAssigneeId = u.id;
    }
  }

  await prisma.tenant.update({
    where: { id: tenantId },
    data: {
      name: body.name,
      logoUrl: body.logoUrl === undefined ? undefined : body.logoUrl === "" ? null : body.logoUrl,
      vipThreshold: body.vipThreshold,
      normalThreshold: body.normalThreshold,
      staleDealDays: body.staleDealDays,
      autoFollowUps: body.autoFollowUps,
      autoInvoiceOnWin: body.autoInvoiceOnWin,
      defaultCountryCode: body.defaultCountryCode,
      settings: settings as Prisma.InputJsonObject
    }
  });

  // new thresholds => every existing customer must be re-tiered
  const reclassified = thresholdsChanged ? await reclassifyTenantCustomers(tenantId) : 0;

  // field NAMES only, never values (they may contain secrets)
  await audit(user, "tenant.update", "tenant", tenantId, { fields: Object.keys(body), reclassified });
  return { id: tenantId, reclassified };
}

/** Company admin rotates the webhook secret. Returned ONCE: update it in the invoicing system. */
export async function rotateWebhookSecret(user: AuthUser) {
  const webhookSecret = newWebhookSecret();
  await prisma.tenant.update({ where: { id: user.tenantId! }, data: { webhookSecret } });
  await audit(user, "tenant.rotate_webhook_secret", "tenant", user.tenantId!);
  return { webhookSecret };
}

// ===================== Audit log =====================

export async function listAuditLogs(user: AuthUser, q: AuditLogQuery) {
  const tenantId = user.tenantId!;
  const where: Prisma.AuditLogWhereInput = {
    tenantId,
    ...(q.action ? { action: { startsWith: q.action } } : {})
  };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.auditLog.count({ where })
  ]);
  const ids = [...new Set(items.map((i) => i.userId).filter((x): x is string => !!x))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids }, tenantId }, select: { id: true, name: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name]));
  return {
    items: items.map((i) => ({ ...i, userName: i.userId ? names.get(i.userId) ?? null : null })),
    total,
    page: q.page,
    pageSize: q.pageSize
  };
}

// ===================== Custom fields =====================

export function listCustomFields(user: AuthUser) {
  return prisma.customFieldDef.findMany({ where: { tenantId: user.tenantId! }, orderBy: { label: "asc" } });
}

export async function createCustomField(user: AuthUser, body: CustomFieldInput) {
  try {
    return await prisma.customFieldDef.create({ data: { ...body, tenantId: user.tenantId! } });
  } catch (e) {
    if (isUniqueViolation(e)) throw new HttpError(409, "A field with this key already exists");
    throw e;
  }
}

/** Existing customers keep their stored value for a deleted key; it is simply no longer shown/accepted. */
export async function deleteCustomField(user: AuthUser, id: string) {
  const r1 = await prisma.customFieldDef.deleteMany({ where: { id, tenantId: user.tenantId! } });
  if (!r1.count) throw new HttpError(404, "Not found");
  return { ok: true };
}

// ===================== Pipeline stages =====================

export function listStages(user: AuthUser) {
  return prisma.pipelineStage.findMany({ where: { tenantId: user.tenantId! }, orderBy: { order: "asc" } });
}

export async function createStage(user: AuthUser, body: StageCreateInput) {
  if (body.isWon && body.isLost) throw new HttpError(400, "A stage cannot be both Won and Lost");
  const tenantId = user.tenantId!;
  const last = await prisma.pipelineStage.findFirst({ where: { tenantId }, orderBy: { order: "desc" } });
  return prisma.pipelineStage.create({ data: { ...body, tenantId, order: (last?.order ?? -1) + 1 } });
}

/** ids = every stage id of the company, in the new order. */
export async function reorderStages(user: AuthUser, ids: string[]) {
  const tenantId = user.tenantId!;
  const stages = await prisma.pipelineStage.findMany({ where: { tenantId }, select: { id: true } });
  const same = ids.length === stages.length && new Set(ids).size === ids.length && stages.every((s) => ids.includes(s.id));
  if (!same) throw new HttpError(400, "ids must contain every stage of the company exactly once");
  await prisma.$transaction(ids.map((id, order) => prisma.pipelineStage.update({ where: { id }, data: { order } })));
  return { ok: true };
}

export async function updateStage(user: AuthUser, id: string, body: StagePatchInput) {
  const tenantId = user.tenantId!;
  const stage = await prisma.pipelineStage.findFirst({ where: { id, tenantId } });
  if (!stage) throw new HttpError(404, "Not found");
  const isWon = body.isWon ?? stage.isWon;
  const isLost = body.isLost ?? stage.isLost;
  if (isWon && isLost) throw new HttpError(400, "A stage cannot be both Won and Lost");
  return prisma.pipelineStage.update({ where: { id: stage.id }, data: body });
}

export async function deleteStage(user: AuthUser, id: string) {
  const tenantId = user.tenantId!;
  const stage = await prisma.pipelineStage.findFirst({ where: { id, tenantId } });
  if (!stage) throw new HttpError(404, "Not found");

  if ((await prisma.pipelineStage.count({ where: { tenantId } })) <= 1) {
    throw new HttpError(409, "At least one stage is required");
  }
  // reports need at least one Won and one Lost stage to compute conversion
  for (const flag of ["isWon", "isLost"] as const) {
    if (stage[flag] && !(await prisma.pipelineStage.count({ where: { tenantId, id: { not: stage.id }, [flag]: true } }))) {
      throw new HttpError(409, `Keep at least one ${flag === "isWon" ? "Won" : "Lost"} stage`);
    }
  }
  if (await prisma.deal.count({ where: { stageId: stage.id, tenantId } })) {
    throw new HttpError(409, "Stage still has deals. Move them first.");
  }
  await prisma.pipelineStage.delete({ where: { id: stage.id } }); // FK violation (race) -> 409 via errorHandler
  return { ok: true };
}
