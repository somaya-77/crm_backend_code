import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { customerScope } from "../lib/crm";
import { sendSms, sendWhatsApp } from "../lib/messaging";
import { decryptSecret } from "../lib/secrets";
import type { AuthUser } from "../middleware/auth";
import { ChannelSettings, HttpError, ProviderResult, SendMessageInput } from "../utility/types";



/** Returns the stored message plus `ok` so the controller can answer 200 (sent) or 502 (provider failed). */
export async function sendMessage(user: AuthUser, body: SendMessageInput) {
  const tenantId = user.tenantId!;

  // visible to this user and not deleted
  const customer = await prisma.customer.findFirst({
    where: { ...(await customerScope(user)), id: body.customerId }
  });
  if (!customer) throw new HttpError(404, "Customer not found");

  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
  if (body.channel === "WHATSAPP" && !tenant.plan.whatsapp) {
    throw new HttpError(402, "WhatsApp is not included in your plan. Upgrade to Pro or Enterprise.");
  }

  const settings = (tenant.settings ?? {}) as { sms?: ChannelSettings; whatsapp?: ChannelSettings };
  const stored = body.channel === "SMS" ? settings.sms : settings.whatsapp;
  if (!stored?.apiUrl || !stored?.apiKey) {
    throw new HttpError(400, `${body.channel} is not configured for this company. Ask your admin to set it up in Settings.`);
  }
  // keys are stored encrypted (legacy plaintext values still work)
  let creds: ChannelSettings;
  try {
    creds = { apiUrl: stored.apiUrl, apiKey: decryptSecret(stored.apiKey) };
  } catch {
    throw new HttpError(500, "Messaging credentials cannot be read. Ask your admin to save them again in Settings.");
  }

  const message = await prisma.message.create({
    data: { tenantId, customerId: customer.id, channel: body.channel, body: body.body }
  });

  let result: ProviderResult;
  try {
    result = body.channel === "SMS"
      ? await sendSms(creds, customer.phone, body.body, tenant.defaultCountryCode)
      : await sendWhatsApp(creds, customer.phone, body.body, tenant.defaultCountryCode);
  } catch (e) {
    // never leave the message stuck in PENDING
    result = { ok: false, error: e instanceof Error ? e.message : "Provider error" };
  }

  const [updated] = await prisma.$transaction([
    prisma.message.update({
      where: { id: message.id },
      data: {
        status: result.ok ? "SENT" : "FAILED",
        providerRef: result.providerRef ?? null,
        error: result.ok ? null : (result.error ?? "Unknown provider error").slice(0, 300),
        sentAt: result.ok ? new Date() : null
      }
    }),
    prisma.activity.create({
      data: {
        tenantId,
        customerId: customer.id,
        userId: user.id,
        type: "MESSAGE",
        content: `${body.channel}: ${body.body}${result.ok ? "" : " (failed to send)"}`
      }
    })
  ]);
  return { ok: result.ok, message: updated };
}


export async function listThreads(user: AuthUser, search?: string) {
  const scope = await customerScope(user);
  const q = search?.trim();

  const customers = await prisma.customer.findMany({
    where: {
      ...scope,
      ...(q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
      messages: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, body: true, channel: true, status: true, createdAt: true },
      },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return customers
    .map((c) => {
      const last = c.messages[0];
      return {
        customerId: c.id,
        customerName: c.fullName,
        phone: c.phone,
        lastMessage: last?.body ?? null,
        lastChannel: last?.channel ?? null,
        lastStatus: last?.status ?? null,
        lastAt: last?.createdAt ?? null,
      };
    })
    .sort((a, b) => {
      if (!a.lastAt && !b.lastAt) return 0;
      if (!a.lastAt) return 1;
      if (!b.lastAt) return -1;
      return new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime();
    });
}

export async function listCustomerMessages(user: AuthUser, customerId: string) {
  const scope = await customerScope(user);
  const customer = await prisma.customer.findFirst({
    where: { ...scope, id: customerId },
    select: { id: true, fullName: true, phone: true },
  });
  if (!customer) throw new HttpError(404, "Customer not found");

  const messages = await prisma.message.findMany({
    where: { tenantId: user.tenantId!, customerId: customer.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      channel: true,
      status: true,
      body: true,
      error: true,
      sentAt: true,
      createdAt: true,
    },
  });

  return { customer, messages };
}

export async function listTemplates(user: AuthUser) {
  return prisma.messageTemplate.findMany({
    where: { tenantId: user.tenantId! },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, body: true },
  });
}