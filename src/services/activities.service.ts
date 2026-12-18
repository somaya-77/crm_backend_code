import { prisma } from "../lib/prisma";
import { customerScope } from "../lib/crm";
// import { HttpError } from "../lib/http";
import type { AuthUser } from "../middleware/auth";
import type { activityCustomer, ActivityInput, activityInput, ActivityQuery } from "../utility/schema";
import { HttpError } from "../utility/types";



/** The customer must be inside the user's visibility and not deleted. */
async function assertCustomerVisible(user: AuthUser, customerId: string) {
  const customer = await prisma.customer.findFirst({
    where: { ...(await customerScope(user)), id: customerId },
    select: { id: true }
  });
  if (!customer) throw new HttpError(404, "Customer not found");
  return customer;
}

/** Timeline of one customer (paged). */
export async function listActivities(user: AuthUser, q: ActivityQuery) {
  await assertCustomerVisible(user, q.customerId);

  const where = { tenantId: user.tenantId!, customerId: q.customerId, ...(q.type ? { type: q.type } : {}) };
  const [items, total] = await Promise.all([
    prisma.activity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: { user: { select: { name: true } } }
    }),
    prisma.activity.count({ where })
  ]);
  return { items, total, page: q.page, pageSize: q.pageSize };
}

/** Add a note / call / email log. */
export async function createActivity(user: AuthUser, body: ActivityInput) {
  await assertCustomerVisible(user, body.customerId);
  return prisma.activity.create({
    data: { ...body, tenantId: user.tenantId!, userId: user.id },
    include: { user: { select: { name: true } } }
  });
}
