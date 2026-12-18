import { prisma } from "./prisma";
import { DEFAULT_STAGES } from "./crm";
import { BillingCycle } from "../utility/types";
import { hashPassword } from "../utility/schema";
import { newWebhookSecret } from "../utility/constance";


/** Creates a company with its admin account and default pipeline stages. */
export async function createTenantWithAdmin(input: {
  name: string;
  slug: string;
  planId: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  billingCycle?: BillingCycle;
  subscriptionEndsAt?: Date | null; // e.g. now + 14 days for a free trial
}) {
  const passwordHash = await hashPassword(input.adminPassword);
  return prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        name: input.name,
        slug: input.slug,
        planId: input.planId,
        webhookSecret: newWebhookSecret(),
        billingCycle: input.billingCycle ?? "MONTHLY",
        subscriptionEndsAt: input.subscriptionEndsAt ?? null
      }
    });
    await tx.user.create({
      data: {
        tenantId: tenant.id,
        name: input.adminName,
        email: input.adminEmail.toLowerCase(),
        passwordHash,
        role: "COMPANY_ADMIN"
      }
    });
    await tx.pipelineStage.createMany({
      data: DEFAULT_STAGES.map((s, i) => ({ ...s, order: i, tenantId: tenant.id }))
    });
    return tenant;
  });
}
