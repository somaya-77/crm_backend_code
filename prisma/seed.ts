import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { createTenantWithAdmin } from "../src/lib/tenants";
import { classify, leadScore, normalizePhone, recomputeCustomer } from "../src/lib/crm";

const NAMES = ["أحمد محمود", "منى سيد", "خالد عمر", "سارة علي", "يوسف حسن", "نور إبراهيم", "محمد فتحي", "هبة مصطفى", "عمرو سمير", "دينا أشرف", "Karim Adel", "Laila Hassan", "Omar Nabil", "Mariam Tarek"];
const CITIES = ["Cairo", "Alexandria", "Giza", "Mansoura", "Tanta"];

/** Prices in USD. Yearly = 10 x monthly (2 months free). */
const PLANS = [
  { code: "BASIC", name: "Basic", maxUsers: 3, maxCustomers: 1000, whatsapp: false, priceMonthly: 19, priceYearly: 190, sortOrder: 1 },
  { code: "PRO", name: "Pro", maxUsers: 10, maxCustomers: 25000, whatsapp: true, priceMonthly: 49, priceYearly: 490, sortOrder: 2 },
  { code: "ENTERPRISE", name: "Enterprise", maxUsers: null, maxCustomers: null, whatsapp: true, priceMonthly: 129, priceYearly: 1290, sortOrder: 3 }
];

async function main() {
  // upsert WITH update so re-running the seed refreshes prices/limits of existing plans
  const plans = await Promise.all(
    PLANS.map((p) => prisma.plan.upsert({ where: { code: p.code }, update: p, create: p }))
  );
  const pro = plans.find((p) => p.code === "PRO")!;

  const superEmail = (process.env.SUPER_ADMIN_EMAIL ?? "superadmin@example.com").toLowerCase();
  const superPass = process.env.SUPER_ADMIN_PASSWORD ?? "SuperAdmin@123";
  await prisma.user.upsert({
    where: { email: superEmail },
    update: {},
    create: { name: "Super Admin", email: superEmail, passwordHash: await bcrypt.hash(superPass, 10), role: "SUPER_ADMIN" }
  });

  if (await prisma.tenant.findUnique({ where: { slug: "demo" } })) {
    console.log("Demo tenant already exists - skipping demo data.");
    return;
  }

  const tenant = await createTenantWithAdmin({
    name: "Demo Company", slug: "demo", planId: pro.id,
    adminName: "Demo Admin", adminEmail: "admin@demo.com", adminPassword: "Admin@12345"
  });

  const hash = await bcrypt.hash("Password@123", 10);
  const admin = await prisma.user.findFirstOrThrow({ where: { tenantId: tenant.id } });
  const manager = await prisma.user.create({ data: { tenantId: tenant.id, name: "Demo Manager", email: "manager@demo.com", passwordHash: hash, role: "MANAGER" } });
  const agent1 = await prisma.user.create({ data: { tenantId: tenant.id, name: "Demo Agent 1", email: "agent1@demo.com", passwordHash: hash, role: "AGENT", managerId: manager.id } });
  const agent2 = await prisma.user.create({ data: { tenantId: tenant.id, name: "Demo Agent 2", email: "agent2@demo.com", passwordHash: hash, role: "AGENT", managerId: manager.id } });
  const owners = [admin, manager, agent1, agent2];

  await prisma.customFieldDef.createMany({ data: [
    { tenantId: tenant.id, key: "commercial_register", label: "Commercial register", type: "text" },
    { tenantId: tenant.id, key: "expected_budget", label: "Expected budget", type: "number" }
  ] });

  const stages = await prisma.pipelineStage.findMany({ where: { tenantId: tenant.id }, orderBy: { order: "asc" } });
  const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } });

  for (let i = 0; i < 28; i++) {
    const total = [0, 3000, 8000, 15000, 28000, 62000, 90000][i % 7];
    const tier = classify(total, t);
    const email = i % 3 === 0 ? undefined : `customer${i}@example.com`;
    const customer = await prisma.customer.create({
      data: {
        tenantId: tenant.id,
        fullName: `${NAMES[i % NAMES.length]}${i >= NAMES.length ? ` ${i}` : ""}`,
        phone: normalizePhone(`0100000${String(1000 + i)}`),
        email,
        company: i % 2 ? `Company ${i}` : undefined,
        city: CITIES[i % CITIES.length],
        openingBalance: total,
        totalPurchases: total,
        tier,
        leadScore: leadScore({ tier, invoiceCount: 0, email, company: i % 2 ? "x" : null }),
        assignedAgentId: owners[i % owners.length].id,
        customFields: { commercial_register: `CR-${10000 + i}`, expected_budget: total * 2 }
      }
    });
    if (i % 2 === 0) {
      const stage = stages[i % stages.length];
      await prisma.deal.create({
        data: { tenantId: tenant.id, title: `Deal ${i + 1}`, value: 5000 + i * 700, customerId: customer.id, stageId: stage.id, ownerId: customer.assignedAgentId }
      });
    }
    for (let k = 0; k < (i % 4); k++) {
      const d = new Date();
      d.setMonth(d.getMonth() - k);
      await prisma.invoice.create({
        data: { tenantId: tenant.id, customerId: customer.id, number: `INV-S${i}-${k}`, amount: 1500 + ((i * 313 + k * 700) % 9000), status: "PAID", issuedAt: d, items: [{ description: "Service", qty: 1, price: 1500 }] }
      });
    }
    await recomputeCustomer(customer.id);
    if (i % 5 === 0) {
      await prisma.task.create({
        data: {
          tenantId: tenant.id, title: `Follow up with customer #${i + 1}`, customerId: customer.id,
          assigneeId: customer.assignedAgentId, createdById: admin.id,
          dueAt: new Date(Date.now() + (i - 5) * 86400000)
        }
      });
      await prisma.activity.create({ data: { tenantId: tenant.id, customerId: customer.id, userId: customer.assignedAgentId, type: "CALL", content: "Intro call - interested in the premium package." } });
    }
  }

  console.log("Seed complete.");
  console.log(`  Super admin : ${superEmail} / ${superPass}`);
  console.log("  Company admin: admin@demo.com / Admin@12345");
  console.log("  Manager      : manager@demo.com / Password@123");
  console.log("  Agent        : agent1@demo.com / Password@123");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());