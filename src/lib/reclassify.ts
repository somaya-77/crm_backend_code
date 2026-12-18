import { prisma } from "./prisma";

/**
 * Re-tiers EVERY customer of a tenant (deleted ones too, so restored customers are correct)
 * after vipThreshold / normalThreshold changed. One UPDATE, no loops.
 * Mirrors classify() and leadScore() in lib/crm.ts: if you change one, change the other.
 */
export async function reclassifyTenantCustomers(tenantId: string): Promise<number> {
  const t = await prisma.tenant.findUniqueOrThrow({
    where: { id: tenantId },
    select: { vipThreshold: true, normalThreshold: true }
  });
  const vip = Number(t.vipThreshold);
  const normal = Number(t.normalThreshold);

  return prisma.$executeRaw`
    UPDATE "Customer" SET
      "tier" = CASE
        WHEN "totalPurchases" >= ${vip}::numeric THEN 'VIP'::"Tier"
        WHEN "totalPurchases" >= ${normal}::numeric THEN 'NORMAL'::"Tier"
        ELSE 'LOW'::"Tier" END,
      "leadScore" = LEAST(100,
        (CASE
          WHEN "totalPurchases" >= ${vip}::numeric THEN 50
          WHEN "totalPurchases" >= ${normal}::numeric THEN 30
          ELSE 10 END)
        + LEAST("invoiceCount" * 5, 30)
        + (CASE WHEN COALESCE("email", '') <> '' THEN 10 ELSE 0 END)
        + (CASE WHEN COALESCE("company", '') <> '' THEN 10 ELSE 0 END))
    WHERE "tenantId" = ${tenantId}`;
}
