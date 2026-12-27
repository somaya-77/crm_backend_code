import { prisma } from "../lib/prisma";
import { customerScope } from "../lib/crm";
import type { AuthUser } from "../middleware/auth";

export type NotificationType = "TASK_DUE" | "MESSAGE_FAILED" | "INVOICE_SENT";

export type NotificationItem = {
    id: string;
    type: NotificationType;
    title: string;
    description?: string;
    href: string;
    createdAt: string;
};

export async function listNotifications(user: AuthUser): Promise<NotificationItem[]> {
    const tenantId = user.tenantId;
    if (!tenantId) return [];

    const scope = await customerScope(user);
    const now = new Date();
    const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    const [tasks, failedMessages, sentInvoices] = await Promise.all([
        prisma.task.findMany({
            where: {
                tenantId,
                done: false,
                dueAt: { lte: soon },
                ...(user.role === "AGENT" ? { assigneeId: user.id } : {}),
            },
            orderBy: { dueAt: "asc" },
            take: 15,
            select: { id: true, title: true, dueAt: true, customerId: true },
        }),
        prisma.message.findMany({
            where: {
                tenantId,
                status: "FAILED",
                customer: scope,
            },
            orderBy: { createdAt: "desc" },
            take: 15,
            select: { id: true, channel: true, error: true, customerId: true, createdAt: true },
        }),
        user.role === "AGENT"
            ? Promise.resolve([])
            : prisma.invoice.findMany({
                where: {
                    tenantId,
                    status: "SENT",
                    customer: scope,
                },
                orderBy: { issuedAt: "desc" },
                take: 10,
                select: { id: true, number: true, customerId: true, issuedAt: true },
            }),
    ]);

    const items: NotificationItem[] = [
        ...tasks.map((t) => ({
            id: `task:${t.id}`,
            type: "TASK_DUE" as const,
            title: t.title,
            description: t.dueAt ? t.dueAt.toISOString() : undefined,
            href: t.customerId ? `/customers/${t.customerId}` : "/tasks",
            createdAt: (t.dueAt ?? now).toISOString(),
        })),
        ...failedMessages.map((m) => ({
            id: `msg:${m.id}`,
            type: "MESSAGE_FAILED" as const,
            title: `${m.channel} failed`,
            description: m.error ?? undefined,
            href: `/messages?customerId=${encodeURIComponent(m.customerId)}`,
            createdAt: m.createdAt.toISOString(),
        })),
        ...sentInvoices.map((inv) => ({
            id: `inv:${inv.id}`,
            type: "INVOICE_SENT" as const,
            title: `Invoice #${inv.number}`,
            description: "SENT",
            href: "/invoices",
            createdAt: inv.issuedAt.toISOString(),
        })),
    ];

    return items
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 25);
}