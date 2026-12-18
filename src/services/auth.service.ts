import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { signToken } from "../middleware/auth";
import { hashPassword } from "../utility/schema";
import { HttpError } from "../utility/types";

// Compared against when the email does not exist, so response time doesn't reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);

export async function getProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { tenant: { include: { plan: true } } }
  });
  if (!user) throw new HttpError(401, "User not found");
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, tenantId: user.tenantId },
    tenant: user.tenant && {
      id: user.tenant.id,
      name: user.tenant.name,
      slug: user.tenant.slug,
      logoUrl: user.tenant.logoUrl,
      billingCycle: user.tenant.billingCycle,
      subscriptionEndsAt: user.tenant.subscriptionEndsAt, // lets the UI show a "renew" banner
      plan: {
        code: user.tenant.plan.code,
        name: user.tenant.plan.name,
        whatsapp: user.tenant.plan.whatsapp,
        maxUsers: user.tenant.plan.maxUsers,
        maxCustomers: user.tenant.plan.maxCustomers
      }
    }
  };
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { tenant: true } });

  // always run bcrypt, even for unknown emails
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.isActive || !passwordOk) throw new HttpError(401, "Invalid credentials");

  if (user.tenant) {
    if (user.tenant.status !== "ACTIVE") throw new HttpError(403, "Subscription suspended");
    if (user.tenant.subscriptionEndsAt && user.tenant.subscriptionEndsAt < new Date()) {
      throw new HttpError(403, "Subscription expired");
    }
  }
  const token = signToken({ id: user.id, tenantId: user.tenantId, role: user.role });
  return { token, ...(await getProfile(user.id)) };
}

export async function changePassword(userId: string, currentPassword: string, newPassword: string) {
  const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!(await bcrypt.compare(currentPassword, me.passwordHash))) {
    throw new HttpError(400, "Current password is incorrect");
  }
  if (newPassword === currentPassword) throw new HttpError(400, "New password must be different");

  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(newPassword) } });
  return { ok: true };
}
