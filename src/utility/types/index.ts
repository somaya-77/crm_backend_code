import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";

export type Db = typeof prisma;
export type BillingCycle = "MONTHLY" | "YEARLY";

export class HttpError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

export type Creds = { apiUrl?: string; apiKey?: string } | undefined;
export type SendResult = { ok: boolean; providerRef?: string; error?: string };


// Deal
export type DealLike = {
    customerId: string;
    stageChangedAt: Date;
    stage: { isWon: boolean; isLost: boolean; staleAfterDays: number | null };
};

// Customers
export type ExportRow = Prisma.CustomerGetPayload<{ include: { assignedAgent: { select: { name: true } } } }>;



// Invoices
export type InvoiceStatusValue = "DRAFT" | "SENT" | "PAID";
export type InvoiceListQuery = { customerId?: string; status?: InvoiceStatusValue; q?: string; page: number; pageSize: number };
export type InvoiceItemInput = { description: string; qty: number; price: number };
export type InvoiceCreateInput = { customerId: string; status: InvoiceStatusValue; items: InvoiceItemInput[] };

// Messages
export type SendMessageInput = { customerId: string; channel: "SMS" | "WHATSAPP"; body: string };

export type ChannelSettings = { apiUrl?: string; apiKey?: string };
export type ProviderResult = { ok: boolean; providerRef?: string | null; error?: string | null };

// Template
export type TemplateInput = { name: string; body: string };

// Tenant
export type ChannelCfg = { apiUrl?: string; apiKey?: string };
export type ChannelInput = { apiUrl: string; apiKey?: string };

export type TenantUpdateInput = {
    name?: string;
    logoUrl?: string;
    vipThreshold?: number;
    normalThreshold?: number;
    staleDealDays?: number;
    autoFollowUps?: boolean;
    autoInvoiceOnWin?: boolean;
    defaultCountryCode?: string;
    sms?: ChannelInput;
    whatsapp?: ChannelInput;
    defaultAssigneeId?: string | null;
};

export type AuditLogQuery = { action?: string; page: number; pageSize: number };
export type CustomFieldInput = { key: string; label: string; type: "text" | "number" | "date" };
export type StageCreateInput = {
    name: string;
    nameAr?: string;
    color: string;
    staleAfterDays?: number | null;
    isWon: boolean;
    isLost: boolean;
};
export type StagePatchInput = {
    name?: string;
    nameAr?: string | null;
    color?: string;
    staleAfterDays?: number | null;
    isWon?: boolean;
    isLost?: boolean;
};



// Users
type StaffRole = "MANAGER" | "AGENT" | "COMPANY_ADMIN";
export type UserCreateInput = {
    name: string;
    email: string;
    password: string;
    role: StaffRole;
    managerId?: string | null;
    commissionRate: number;
};
export type UserPatchInput = {
    name?: string;
    role?: StaffRole;
    managerId?: string | null;
    isActive?: boolean;
    password?: string;
    commissionRate?: number;
    transferTo?: string;
};


// Webhooks
export type InvoiceWebhookPayload = {
    externalCustomerId: string;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    invoiceExternalId: string;
    invoiceNumber?: string;
    amount: number;
    status: "DRAFT" | "SENT" | "PAID";
    issuedAt?: Date;
};

// Stale
export type StaleInput = {
    stageChangedAt: Date;
    lastContactAt: Date | null;
    isOpen: boolean;
    thresholdDays: number;
};

export type StaleInfo = {
    daysInStage: number;
    daysSinceContact: number | null;
    isStale: boolean;
    staleThresholdDays: number;
};
