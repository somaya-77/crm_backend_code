import { InvoiceStatus, Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";

 // Decimal(12,2)
export const MAX_MONEY = 9_999_999_999;
export const MAX_TASKS_PER_TENANT_RUN = 200;
export const TIMEOUT_MS = 10_000;
export const PREFIX = "enc:v1:";
export const DAY_MS = 86_400_000;
// Dashboard
export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export const newWebhookSecret = () => randomBytes(32).toString("hex");
// Deal
// `satisfies` keeps the literal `true`s, so Prisma infers the exact result type
export const STAGE_SELECT = {
  id: true,
  name: true,
  nameAr: true,
  color: true,
  isWon: true,
  isLost: true,
  staleAfterDays: true
} satisfies Prisma.PipelineStageSelect;


// Customers
export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const TIER_LABEL: Record<string, string> = { VIP: "VIP", NORMAL: "عادي", LOW: "منخفض" };
export const EXPORT_MAX_ROWS = 50_000;

// Tasks
export const TASK_INCLUDE = {
    customer: { select: { id: true, fullName: true } },
    assignee: { select: { id: true, name: true } }
} satisfies Prisma.TaskInclude;

// Deals
export const MAX_DEALS = 1000;


// Templates
export const MAX_TEMPLATES = 50;


// Users
export const publicUser = { id: true, name: true, email: true, role: true, isActive: true, managerId: true, commissionRate: true, createdAt: true };
// what an agent may see about teammates (names show up on timelines / deals)
export const basicUser = { id: true, name: true, role: true, isActive: true };

// Invoices
export const MAX_AMOUNT = 9_999_999_999; // Decimal(12,2)
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const COUNTED_INVOICE_STATUSES: InvoiceStatus[] = ["SENT", "PAID"];
