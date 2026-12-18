
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import {
  assertAssignable,
  assertLimit,
  audit,
  classify,
  customerScope,
  isUniqueViolation,
  leadScore,
  recomputeCustomer,
  validateCustomFields
} from "../lib/crm";
import type { AuthUser } from "../middleware/auth";
import { whatsappLink } from "../lib/messaging";
import { renderTemplate } from "../lib/templates";
import { CustomerInput, importRow, ListQuery, Scope } from "../utility/schema";
import { EXPORT_MAX_ROWS } from "../utility/constance";
import z from "zod";
import { HttpError } from "../utility/types";

// Service layer: business rules + database access. No Express objects (req/res) in this file.



// ---------- Helpers ----------

function toInt(v: unknown, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : fallback;
}

function paging(query: ListQuery) {
  return {
    page: Math.max(1, toInt(query.page, 1)),
    pageSize: Math.min(100, Math.max(1, toInt(query.pageSize, 20)))
  };
}

/** List / export / trash filter: visibility scope + tier + free-text search. */
async function listWhere(user: AuthUser, query: ListQuery, opts: Scope = {}): Promise<Prisma.CustomerWhereInput> {
  const base = await customerScope(user, opts);
  const q = String(query.q ?? "").trim().slice(0, 100);
  const tier = typeof query.tier === "string" ? query.tier : undefined;
  const phoneQ = q.replace(/[\s-]/g, "");
  return {
    ...base,
    ...(tier && ["VIP", "NORMAL", "LOW"].includes(tier) ? { tier: tier as "VIP" | "NORMAL" | "LOW" } : {}),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" as const } },
            { phone: { contains: phoneQ } },
            { email: { contains: q, mode: "insensitive" as const } },
            { company: { contains: q, mode: "insensitive" as const } }
          ]
        }
      : {})
  };
}

/** 404 (not 403) when out of scope, so we don't reveal that the record exists. */
async function loadVisible(user: AuthUser, id: string, opts: Scope = {}) {
  const customer = await prisma.customer.findFirst({ where: { ...(await customerScope(user, opts)), id } });
  if (!customer) throw new HttpError(404, "Not found");
  return customer;
}

/** Clear 409 message; tells the user when the clash is with a customer in the trash. */
async function phoneConflict(tenantId: string, phone: string, excludeId?: string) {
  const clash = await prisma.customer.findFirst({
    where: { tenantId, phone, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { deletedAt: true }
  });
  return new HttpError(
    409,
    clash?.deletedAt
      ? "A deleted customer with this phone is in the trash. Restore it instead of creating a new one."
      : "A customer with this phone already exists"
  );
}


// ---------- Queries ----------

export async function listCustomers(user: AuthUser, query: ListQuery) {
  const where = await listWhere(user, query);
  const { page, pageSize } = paging(query);
  const [items, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { assignedAgent: { select: { id: true, name: true } } }
    }),
    prisma.customer.count({ where })
  ]);
  return { items, total, page, pageSize };
}

export async function listTrash(user: AuthUser, query: ListQuery) {
  const where = await listWhere(user, query, { trash: true });
  const { page, pageSize } = paging(query);
  const [items, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      orderBy: { deletedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { assignedAgent: { select: { id: true, name: true } } }
    }),
    prisma.customer.count({ where })
  ]);
  return { items, total, page, pageSize };
}

export async function getCustomer(user: AuthUser, id: string) {
  // single query: scope check + full profile together
  const customer = await prisma.customer.findFirst({
    where: { ...(await customerScope(user)), id },
    include: {
      assignedAgent: { select: { id: true, name: true } },
      activities: { orderBy: { createdAt: "desc" }, take: 50, include: { user: { select: { name: true } } } },
      invoices: { orderBy: { issuedAt: "desc" }, take: 100 },
      messages: { orderBy: { createdAt: "desc" }, take: 30 },
      deals: { include: { stage: true }, orderBy: { createdAt: "desc" }, take: 100 },
      tasks: { orderBy: { createdAt: "desc" }, take: 100 }
    }
  });
  if (!customer) throw new HttpError(404, "Not found");
  const { defaultCountryCode } = await prisma.tenant.findUniqueOrThrow({
    where: { id: customer.tenantId },
    select: { defaultCountryCode: true }
  });
  // the UI button can open this directly; openWhatsapp() adds a ready message and logs the contact
  return { ...customer, whatsappUrl: whatsappLink(customer.phone, defaultCountryCode) };
}

/** Rows for the .xlsx export (audited). The workbook itself is built in customers.excel.ts. */
export async function getExportRows(user: AuthUser, query: ListQuery) {
  const rows = await prisma.customer.findMany({
    where: await listWhere(user, query),
    orderBy: { createdAt: "desc" },
    take: EXPORT_MAX_ROWS,
    include: { assignedAgent: { select: { name: true } } }
  });
  await audit(user, "customer.export", "customer", undefined, { count: rows.length });
  return rows;
}

// ---------- Commands ----------

export async function importCustomers(user: AuthUser, rawRows: unknown[]) {
  const tenantId = user.tenantId!;

  // 0) validate each row on its own: bad rows are reported, good rows are imported
  //    (row number assumes row 1 is the header, so first data row = 2)
  const errors: { row: number; message: string }[] = [];
  const valid: z.infer<typeof importRow>[] = [];
  rawRows.forEach((raw, i) => {
    const parsed = importRow.safeParse(raw);
    if (parsed.success) valid.push(parsed.data);
    else errors.push({ row: i + 2, message: parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ") });
  });

  // 1) duplicates inside the file itself (same normalized phone twice)
  const seen = new Set<string>();
  const unique = valid.filter((row) => {
    if (seen.has(row.phone)) return false;
    seen.add(row.phone);
    return true;
  });
  const duplicatesInFile = valid.length - unique.length;

  // 2) duplicates already in the database. Trash is included ON PURPOSE: the unique
  //    constraint still applies to deleted rows, so they must be reported, not silently skipped.
  const existing = await prisma.customer.findMany({
    where: { tenantId, phone: { in: unique.map((row) => row.phone) } },
    select: { phone: true, deletedAt: true }
  });
  const existingPhones = new Set(existing.map((e) => e.phone));
  const inTrash = existing.filter((e) => e.deletedAt !== null).length;
  const fresh = unique.filter((row) => !existingPhones.has(row.phone));
  const duplicatesInDb = unique.length - fresh.length; // includes the ones in trash

  const summary = { duplicatesInDb, inTrash, duplicatesInFile, invalid: errors.length, errors: errors.slice(0, 100) };

  // 3) nothing new to add: return details without touching limits/DB
  if (fresh.length === 0) {
    return { imported: 0, skipped: rawRows.length, ...summary };
  }

  await assertLimit(tenantId, "customers", fresh.length);
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const result = await prisma.customer.createMany({
    skipDuplicates: true,
    data: fresh.map((row) => {
      const total = row.openingBalance ?? 0;
      const tier = classify(total, tenant);
      return {
        tenantId,
        fullName: row.fullName,
        phone: row.phone,
        email: row.email || null,
        company: row.company || null,
        city: row.city || null,
        openingBalance: total,
        totalPurchases: total,
        tier,
        leadScore: leadScore({ tier, invoiceCount: 0, email: row.email, company: row.company }),
        // same rule as createCustomer: the importer owns the records, so they stay visible to them
        assignedAgentId: user.id
      };
    })
  });
  await audit(user, "customer.import", "customer", undefined, { imported: result.count, rows: rawRows.length });
  return { imported: result.count, skipped: rawRows.length - result.count, ...summary };
}

export async function bulkAssign(user: AuthUser, customerIds: string[], agentId: string) {
  await assertAssignable(user, agentId);
  // only customers inside the caller's own scope can be moved
  const where = { ...(await customerScope(user)), id: { in: customerIds } };
  const result = await prisma.customer.updateMany({ where, data: { assignedAgentId: agentId } });
  await audit(user, "customer.bulk_assign", "customer", undefined, { count: result.count, agentId });
  return { updated: result.count };
}

export async function createCustomer(user: AuthUser, body: CustomerInput) {
  if (user.role === "AGENT" && body.openingBalance) {
    throw new HttpError(403, "Agents cannot set an opening balance");
  }
  await assertAssignable(user, body.assignedAgentId);
  const tenantId = user.tenantId!;
  await assertLimit(tenantId, "customers");
  const [tenant, customFields] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }),
    validateCustomFields(tenantId, body.customFields)
  ]);
  const total = body.openingBalance ?? 0;
  const tier = classify(total, tenant);
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          tenantId,
          fullName: body.fullName,
          phone: body.phone,
          email: body.email || null,
          company: body.company || null,
          city: body.city || null,
          openingBalance: total,
          totalPurchases: total,
          tier,
          leadScore: leadScore({ tier, invoiceCount: 0, email: body.email, company: body.company }),
          customFields,
          // agents own what they create; admins/managers may assign explicitly (default: themselves)
          assignedAgentId: user.role === "AGENT" ? user.id : body.assignedAgentId ?? user.id
        }
      });
      await tx.activity.create({
        data: { tenantId, customerId: created.id, userId: user.id, type: "SYSTEM", content: "Customer created" }
      });
      return created;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw await phoneConflict(tenantId, body.phone);
    throw e;
  }
}

export async function updateCustomer(user: AuthUser, id: string, body: Partial<CustomerInput>) {
  const existing = await loadVisible(user, id);

  // reassignment rules: agents never; only the company admin may leave a customer unassigned
  if (body.assignedAgentId !== undefined) {
    if (user.role === "AGENT") throw new HttpError(403, "Agents cannot reassign customers");
    if (body.assignedAgentId === null && user.role !== "COMPANY_ADMIN") {
      throw new HttpError(403, "Only the company admin can leave a customer unassigned");
    }
    await assertAssignable(user, body.assignedAgentId);
  }
  // financial field: agents may send it unchanged (forms usually do) but not change it
  if (
    user.role === "AGENT" &&
    body.openingBalance !== undefined &&
    body.openingBalance !== Number(existing.openingBalance)
  ) {
    throw new HttpError(403, "Agents cannot change the opening balance");
  }

  const { openingBalance, email, customFields, assignedAgentId, fullName, phone, company, city } = body;

  const current =
    existing.customFields && typeof existing.customFields === "object" && !Array.isArray(existing.customFields)
      ? (existing.customFields as Prisma.JsonObject)
      : {};
  const mergedCustomFields =
    customFields !== undefined
      ? ({ ...current, ...(await validateCustomFields(existing.tenantId, customFields)) } as Prisma.InputJsonObject)
      : undefined;

  const data: Prisma.CustomerUncheckedUpdateInput = {
    ...(fullName !== undefined ? { fullName } : {}),
    ...(phone !== undefined ? { phone } : {}),
    ...(email !== undefined ? { email: email || null } : {}),
    ...(company !== undefined ? { company: company || null } : {}),
    ...(city !== undefined ? { city: city || null } : {}),
    ...(openingBalance !== undefined ? { openingBalance } : {}),
    ...(assignedAgentId !== undefined ? { assignedAgentId } : {}),
    ...(mergedCustomFields !== undefined ? { customFields: mergedCustomFields } : {})
  };

  const reassigned = assignedAgentId !== undefined && assignedAgentId !== existing.assignedAgentId;
  const newOwner =
    reassigned && assignedAgentId
      ? await prisma.user.findUnique({ where: { id: assignedAgentId }, select: { name: true } })
      : null;

  try {
    await prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: existing.id }, data });
      if (reassigned) {
        await tx.activity.create({
          data: {
            tenantId: existing.tenantId,
            customerId: existing.id,
            userId: user.id,
            type: "SYSTEM",
            content: newOwner ? `Customer reassigned to ${newOwner.name}` : "Customer unassigned"
          }
        });
      }
    });
  } catch (e) {
    if (isUniqueViolation(e) && phone) throw await phoneConflict(existing.tenantId, phone, existing.id);
    throw e;
  }

  // balance / email / company affect tier and lead score
  if (openingBalance !== undefined || email !== undefined || company !== undefined) {
    await recomputeCustomer(existing.id);
  }
  return prisma.customer.findUniqueOrThrow({
    where: { id: existing.id },
    include: { assignedAgent: { select: { id: true, name: true } } }
  });
}

/**
 * wa.me button. Placeholders {{name}} {{company}} {{agent}} {{tenant}} are filled in.
 * Logging the click on the timeline matters: it counts as CONTACT, so the deal is not reported as forgotten.
 */
export async function openWhatsapp(user: AuthUser, id: string, body: { templateId?: string; text?: string }) {
  const customer = await loadVisible(user, id);

  const [tenant, me, template] = await Promise.all([
    prisma.tenant.findUniqueOrThrow({ where: { id: customer.tenantId }, select: { name: true, defaultCountryCode: true } }),
    prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true } }),
    body.templateId
      ? prisma.messageTemplate.findFirst({ where: { id: body.templateId, tenantId: customer.tenantId } })
      : Promise.resolve(null)
  ]);
  if (body.templateId && !template) throw new HttpError(404, "Template not found");

  const raw = template?.body ?? body.text ?? "";
  const text = raw
    ? renderTemplate(raw, { name: customer.fullName, company: customer.company, agent: me.name, tenant: tenant.name })
    : "";
  const url = whatsappLink(customer.phone, tenant.defaultCountryCode, text || undefined);

  await prisma.activity.create({
    data: {
      tenantId: customer.tenantId,
      customerId: customer.id,
      userId: user.id,
      type: "MESSAGE",
      content: text ? `WhatsApp chat opened: ${text.slice(0, 200)}` : "WhatsApp chat opened"
    }
  });
  return { url, text };
}

export async function softDeleteCustomer(user: AuthUser, id: string) {
  const existing = await loadVisible(user, id);
  await prisma.$transaction([
    prisma.customer.update({ where: { id: existing.id }, data: { deletedAt: new Date(), deletedById: user.id } }),
    prisma.activity.create({
      data: { tenantId: existing.tenantId, customerId: existing.id, userId: user.id, type: "SYSTEM", content: "Customer deleted" }
    })
  ]);
  await audit(user, "customer.delete", "customer", existing.id, { name: existing.fullName });
  return { ok: true };
}

export async function restoreCustomer(user: AuthUser, id: string) {
  const existing = await loadVisible(user, id, { trash: true });
  await assertLimit(existing.tenantId, "customers"); // restoring takes a plan slot again
  const [restored] = await prisma.$transaction([
    prisma.customer.update({ where: { id: existing.id }, data: { deletedAt: null, deletedById: null } }),
    prisma.activity.create({
      data: { tenantId: existing.tenantId, customerId: existing.id, userId: user.id, type: "SYSTEM", content: "Customer restored" }
    })
  ]);
  await audit(user, "customer.restore", "customer", existing.id, { name: existing.fullName });
  return restored;
}

export async function permanentDeleteCustomer(user: AuthUser, id: string) {
  const existing = await loadVisible(user, id, { trash: true });
  await prisma.customer.delete({ where: { id: existing.id } }); // cascades invoices/deals/activities/tasks/messages
  await audit(user, "customer.permanent_delete", "customer", existing.id, { name: existing.fullName });
  return { ok: true };
}
