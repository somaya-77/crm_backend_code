
import z from "zod";
import bcrypt from "bcryptjs";
import { phoneField } from "../../lib/crm";
import { MAX_MONEY } from "../constance";


const statusEnum = z.enum(["DRAFT", "SENT", "PAID"]);

// ---------- Common Validations ----------
const isoDate = z.string().datetime({ offset: true });

// ---------- Password Validations ----------

const BCRYPT_ROUNDS = 12;

/** bcrypt silently ignores everything after 72 bytes, so longer passwords are rejected. */
// Password
export const passwordSchema = z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must be at most 72 characters")
    .regex(/[A-Za-z]/, "Password must contain a letter")
    .regex(/\d/, "Password must contain a digit");

// Month
export const monthQuery = z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "month must look like 2026-11").optional()
});

export const hashPassword = (plain: string) => bcrypt.hash(plain, BCRYPT_ROUNDS);

// ---------- Login Validations ----------
export const loginInput = z.object({
    email: z.string().trim().toLowerCase().email(),
    password: z.string().min(1, "Password is required").max(72),
});

// ---------- Change password Validations ----------
export const updateProfileBody = z.object({
  name: z.string().trim().min(2).max(100),
});

export const changePasswordBody = z.object({
    currentPassword: z.string().min(1).max(72),
    newPassword: passwordSchema,
}).refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
});

// ---------- Customer Validations ----------
export const customerInput = z.object({
    fullName: z.string().trim().min(2).max(200),
    phone: phoneField,
    email: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
    company: z.string().trim().max(200).optional(),
    city: z.string().trim().max(100).optional(),
    openingBalance: z.number().nonnegative().optional(),
    assignedAgentId: z.string().nullable().optional(),
    customFields: z.record(z.string(), z.any()).optional()
});

export const emptyToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);
export const importRow = customerInput.omit({ assignedAgentId: true, customFields: true, openingBalance: true }).extend({
    openingBalance: z.preprocess(emptyToUndefined, z.coerce.number().nonnegative().optional()),
    company: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
    city: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
    email: z.preprocess(emptyToUndefined, z.string().trim().toLowerCase().email().optional())
});



export const importBody = z.object({ rows: z.array(z.unknown()).min(1).max(5000) });

export const bulkAssignBody = z.object({
    customerIds: z.array(z.string()).min(1).max(1000),
    agentId: z.string()
});
export const whatsappBody = z.object({
    templateId: z.string().optional(),
    text: z.string().trim().max(1000).optional()
});

export type CustomerInput = z.infer<typeof customerInput>;
export type ListQuery = { q?: unknown; tier?: unknown; page?: unknown; pageSize?: unknown };
export type Scope = { trash?: boolean };

// ---------- Activities Validations ----------
export const activityCustomer = z.object({
    customerId: z.string(),
    type: z.enum(["NOTE", "CALL", "EMAIL", "MESSAGE", "SYSTEM"]).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(30)
});

export const activityInput = z.object({
    customerId: z.string(),
    type: z.enum(["NOTE", "CALL", "EMAIL"]).default("NOTE"),
    content: z.string().trim().min(1).max(5000)
})

// ---------- Tasks Validations ----------

export type TaskQuery = z.infer<typeof taskQuery>;
export type TaskCreateInput = z.infer<typeof taskCreate>;
export type TaskPatchInput = z.infer<typeof taskPatch>;

export const taskCreate = z.object({
    title: z.string().trim().min(2).max(200),
    dueAt: isoDate.nullable().optional(),
    customerId: z.string().optional(),
    assigneeId: z.string().optional() // default: the current user
});

export const taskPatch = z.object({
    title: z.string().trim().min(2).max(200).optional(),
    dueAt: isoDate.nullable().optional(),
    done: z.boolean().optional(),
    assigneeId: z.string().optional()
})
    .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const taskQuery = z.object({
    done: z.enum(["true", "false"]).optional(),
    assigneeId: z.string().optional(),
    customerId: z.string().optional(),
    overdue: z.enum(["true"]).optional(),
    dueFrom: isoDate.optional(),
    dueTo: isoDate.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

// ---------- Create Deal Validations ----------
export type DealCreateInput = z.infer<typeof dealCreate>;
export type DealPatchInput = z.infer<typeof dealPatch>;
export type DealListFilter = { stageId?: unknown; customerId?: unknown; stale?: unknown };

export const dealCreate = z.object({
    title: z.string().trim().min(2).max(200),
    value: z.number().nonnegative().default(0),
    customerId: z.string(),
    stageId: z.string().optional(),
    ownerId: z.string().optional(),
    expectedClose: isoDate.optional()
});

// ---------- Deal Validations ----------
export const dealPatch = z.object({
    title: z.string().trim().min(2).max(200).optional(),
    value: z.number().nonnegative().optional(),
    stageId: z.string().optional(),
    ownerId: z.string().optional(),
    expectedClose: isoDate.nullable().optional(),
    lostReason: z.string().trim().max(300).nullable().optional()
});

// ---------- Admin Validations ----------
export const planInput = z.object({
    name: z.string().trim().min(2).optional(),
    maxUsers: z.number().int().positive().nullable().optional(),
    maxCustomers: z.number().int().positive().nullable().optional(),
    whatsapp: z.boolean().optional(),
    priceMonthly: z.number().int().nonnegative().optional(),
    priceYearly: z.number().int().nonnegative().optional()
})

// ---------- Create Tenant Validations ----------
export const tenantCreateInput = z.object({
    name: z.string().trim().min(2),
    slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
    planId: z.string(),
    adminName: z.string().trim().min(2),
    adminEmail: z.string().email(),
    adminPassword: passwordSchema,
    billingCycle: z.enum(["MONTHLY", "YEARLY"]).optional(),
    trialDays: z.number().int().min(0).max(365).optional()
})

// ---------- Tenant Validations ----------
export const tenantPatchInput = z.object({
    planId: z.string().optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    billingCycle: z.enum(["MONTHLY", "YEARLY"]).optional(),
    subscriptionEndsAt: isoDate.nullable().optional()
})


const channelInput = z.object({
    apiUrl: z.string().trim().max(500), // "" removes the integration
    apiKey: z.string().trim().max(500).optional() // omitted = keep the stored key
});

export const updateBody = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    logoUrl: z.string().trim().max(500).refine((u) => u === "" || /^https:\/\//i.test(u), "Logo URL must start with https://").optional(),
    vipThreshold: z.number().nonnegative().max(MAX_MONEY).optional(),
    normalThreshold: z.number().nonnegative().max(MAX_MONEY).optional(),
    staleDealDays: z.number().int().min(1).max(365).optional(),
    autoFollowUps: z.boolean().optional(),
    autoInvoiceOnWin: z.boolean().optional(),
    defaultCountryCode: z.string().regex(/^\d{1,3}$/, "Calling code digits only, e.g. 20 or 966").optional(),
    sms: channelInput.optional(),
    whatsapp: channelInput.optional(),
    defaultAssigneeId: z.string().nullable().optional()
});

export const auditQuery = z.object({
    action: z.string().max(60).optional(), // prefix, e.g. "customer." or "customer.export"
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(50)
});

export const customFieldBody = z.object({
    key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/, "Key must start with a letter (letters, digits, _ only)"),
    label: z.string().trim().min(1).max(100),
    type: z.enum(["text", "number", "date"]).default("text")
});

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #1a2b3c");

export const stageCreateBody = z.object({
    name: z.string().trim().min(1).max(60),
    nameAr: z.string().trim().max(60).optional(),
    color: color.default("#64748b"),
    staleAfterDays: z.number().int().min(1).max(365).nullable().optional(), // null/absent = company default
    isWon: z.boolean().default(false),
    isLost: z.boolean().default(false)
});

export const stagePatchBody = z.object({
    name: z.string().trim().min(1).max(60).optional(),
    nameAr: z.string().trim().max(60).nullable().optional(),
    color: color.optional(),
    staleAfterDays: z.number().int().min(1).max(365).nullable().optional(),
    isWon: z.boolean().optional(),
    isLost: z.boolean().optional()
}); // ordering goes through /stages/reorder

export const reorderBody = z.object({ ids: z.array(z.string()).min(1).max(50) });

// ---------- Invoices Validations ----------
const InvoiceItemSchema = z.object({
    description: z.string().trim().min(1).max(300),
    qty: z.number().positive().max(1_000_000),
    price: z.number().nonnegative().max(1_000_000_000)
});

export const listInvoiceQuery = z.object({
    customerId: z.string().optional(),
    status: statusEnum.optional(),
    q: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

export const createInvoiceBody = z.object({
    customerId: z.string(),
    status: statusEnum.default("SENT"),
    items: z.array(InvoiceItemSchema).min(1).max(100)
});

export const statusInvoiceBody = z.object({ status: statusEnum });

// ---------- Messages Validations ----------
export const sendMessageBody = z.object({
    customerId: z.string(),
    channel: z.enum(["SMS", "WHATSAPP"]),
    body: z.string().trim().min(1).max(1000)
});

// ---------- Template Validations ----------
export const templateInput = z.object({
    name: z.string().trim().min(1).max(80),
    body: z.string().trim().min(1).max(1000)
});

// ---------- Admin Validations ----------
export type PlanInput = z.infer<typeof planInput>;
export type TenantCreateInput = z.infer<typeof tenantCreateInput>;
export type TenantPatchInput = z.infer<typeof tenantPatchInput>;


// ---------- Activity Validations ----------
export type ActivityQuery = z.infer<typeof activityCustomer>;
export type ActivityInput = z.infer<typeof activityInput>;


// ---------- Webhooks Validations ----------
export const webhooksPayload = z.object({
    externalCustomerId: z.string().trim().min(1),
    customerName: z.string().trim().min(1),
    customerPhone: phoneField,
    customerEmail: z.string().trim().email().optional().or(z.literal("")),
    invoiceExternalId: z.string().trim().min(1),
    invoiceNumber: z.string().trim().optional(),
    amount: z.number().positive(),
    status: z.enum(["DRAFT", "SENT", "PAID"]).default("PAID"),
    issuedAt: z.coerce.date().optional()
});

// ---------- Users Validations ----------
export const createUserBody = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().toLowerCase().email(),
    password: passwordSchema,
    role: z.enum(["MANAGER", "AGENT", "COMPANY_ADMIN"]).default("AGENT"),
    managerId: z.string().nullable().optional(),
    commissionRate: z.number().min(0).max(100).default(0) // % of every PAID invoice
});

export const patchUserBody = z.object({
    name: z.string().trim().min(2).max(100).optional(),
    role: z.enum(["MANAGER", "AGENT", "COMPANY_ADMIN"]).optional(),
    managerId: z.string().nullable().optional(),
    isActive: z.boolean().optional(),
    password: passwordSchema.optional(),
    commissionRate: z.number().min(0).max(100).optional(),
    // when deactivating: move the user's customers, OPEN deals and open tasks to this user
    transferTo: z.string().optional()
});







