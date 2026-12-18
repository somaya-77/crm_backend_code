import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { hashPassword } from "../utility/schema";
import type { AuthUser } from "../middleware/auth";
import { basicUser, publicUser } from "../utility/constance";
import { assertLimit, audit, isUniqueViolation } from "../lib/crm";
import { HttpError, UserCreateInput, UserPatchInput } from "../utility/types";


/** A manager must be an ACTIVE MANAGER of the same company, and never the user himself. */
async function assertValidManager(tenantId: string, managerId: string, selfId?: string) {
  if (managerId === selfId) throw new HttpError(400, "A user cannot be his own manager");
  const m = await prisma.user.findFirst({
    where: { id: managerId, tenantId, role: "MANAGER", isActive: true },
    select: { id: true }
  });
  if (!m) throw new HttpError(400, "Invalid manager");
}

/** Managers/admins need emails (team screen, assignment dropdowns); agents only get id/name/role. */
export async function listUsers(user: AuthUser) {
  const where = { tenantId: user.tenantId! };
  if (user.role === "AGENT") {
    return prisma.user.findMany({ where, select: basicUser, orderBy: { createdAt: "asc" } });
  }
  return prisma.user.findMany({ where, select: publicUser, orderBy: { createdAt: "asc" } });
}

export async function createUser(user: AuthUser, body: UserCreateInput) {
  const tenantId = user.tenantId!;

  // only agents report to a manager
  const managerId = body.role === "AGENT" ? body.managerId || null : null;
  if (managerId) await assertValidManager(tenantId, managerId);
  await assertLimit(tenantId, "users");

  try {
    const created = await prisma.user.create({
      data: {
        tenantId,
        name: body.name,
        email: body.email,
        passwordHash: await hashPassword(body.password),
        role: body.role,
        managerId,
        commissionRate: body.commissionRate
      },
      select: publicUser
    });
    await audit(user, "user.create", "user", created.id, { role: created.role });
    return created;
  } catch (e) {
    if (isUniqueViolation(e)) throw new HttpError(409, "A user with this email already exists");
    throw e;
  }
}

export async function updateUser(me: AuthUser, id: string, body: UserPatchInput) {
  const tenantId = me.tenantId!;

  const target = await prisma.user.findFirst({ where: { id, tenantId } });
  if (!target) throw new HttpError(404, "Not found");

  if (target.id === me.id && (body.isActive === false || (body.role && body.role !== "COMPANY_ADMIN"))) {
    throw new HttpError(400, "You cannot demote or deactivate yourself");
  }
  if (body.isActive === true && !target.isActive) await assertLimit(tenantId, "users");

  const newRole = body.role ?? target.role;

  // a manager who still has a team cannot be turned into something else
  if (body.role && body.role !== target.role && target.role === "MANAGER") {
    const members = await prisma.user.count({ where: { managerId: target.id, tenantId } });
    if (members) throw new HttpError(409, "This manager still has team members. Move them to another manager first.");
  }

  // managerId: undefined = unchanged. Non-agents never have a manager.
  let managerId = body.managerId;
  if (newRole !== "AGENT") managerId = target.managerId ? null : undefined;
  else if (managerId) await assertValidManager(tenantId, managerId, target.id);

  // deactivate + hand over the work
  let transferTo: string | undefined;
  if (body.transferTo) {
    if (body.isActive !== false) throw new HttpError(400, "transferTo can only be used when deactivating a user");
    if (body.transferTo === target.id) throw new HttpError(400, "Cannot transfer to the same user");
    const dest = await prisma.user.findFirst({
      where: { id: body.transferTo, tenantId, isActive: true },
      select: { id: true }
    });
    if (!dest) throw new HttpError(400, "Invalid transfer target");
    transferTo = dest.id;
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (transferTo) {
      await tx.customer.updateMany({ where: { tenantId, assignedAgentId: target.id }, data: { assignedAgentId: transferTo } });
      // closed (won/lost) deals keep their original owner: they are history
      await tx.deal.updateMany({
        where: { tenantId, ownerId: target.id, stage: { isWon: false, isLost: false } },
        data: { ownerId: transferTo }
      });
      await tx.task.updateMany({ where: { tenantId, assigneeId: target.id, done: false }, data: { assigneeId: transferTo } });
    }
    return tx.user.update({
      where: { id: target.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(managerId !== undefined ? { managerId } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.commissionRate !== undefined ? { commissionRate: body.commissionRate } : {}),
        ...(body.password ? { passwordHash: await hashPassword(body.password) } : {})
      },
      select: publicUser
    });
  });

  // field names only: never log the password
  await audit(me, "user.update", "user", target.id, {
    fields: Object.keys(body),
    ...(body.role && body.role !== target.role ? { roleFrom: target.role, roleTo: body.role } : {}),
    transferTo: transferTo ?? null
  });
  return updated;
}
