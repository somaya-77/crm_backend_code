import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";
// import { HttpError } from "../lib/http";
import type { AuthUser } from "../middleware/auth";
import { TASK_INCLUDE } from "../utility/constance";
import { assertAssignable, customerScope, taskScope } from "../lib/crm";
import { TaskCreateInput, TaskPatchInput, TaskQuery } from "../utility/schema";
import { HttpError } from "../utility/types";

/** Who may modify: agents only their own tasks; managers/admins any task they can see. 404 otherwise. */
async function loadEditable(user: AuthUser, id: string) {
  const task = await prisma.task.findFirst({
    where: { id, ...(await taskScope(user)), ...(user.role === "AGENT" ? { assigneeId: user.id } : {}) }
  });
  if (!task) throw new HttpError(404, "Not found");
  return task;
}

export async function listTasks(user: AuthUser, q: TaskQuery) {
  const dueAt: Prisma.DateTimeNullableFilter = {};
  if (q.overdue) dueAt.lt = new Date();
  if (q.dueFrom) dueAt.gte = new Date(q.dueFrom);
  if (q.dueTo) dueAt.lte = new Date(q.dueTo);

  const where: Prisma.TaskWhereInput = {
    ...(await taskScope(user)),
    ...(q.done ? { done: q.done === "true" } : {}),
    ...(q.overdue ? { done: false } : {}),
    ...(q.assigneeId ? { assigneeId: q.assigneeId } : {}),
    ...(q.customerId ? { customerId: q.customerId } : {}),
    ...(Object.keys(dueAt).length ? { dueAt } : {})
  };

  const [items, total] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: [{ done: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: TASK_INCLUDE
    }),
    prisma.task.count({ where })
  ]);
  return { items, total, page: q.page, pageSize: q.pageSize };
}

export async function createTask(user: AuthUser, body: TaskCreateInput) {
  const tenantId = user.tenantId!;

  // agents can only pick themselves, managers their team, admins anyone active in the tenant
  await assertAssignable(user, body.assigneeId);

  if (body.customerId) {
    const customer = await prisma.customer.findFirst({
      where: { ...(await customerScope(user)), id: body.customerId },
      select: { id: true }
    });
    if (!customer) throw new HttpError(404, "Customer not found");
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.task.create({
      data: {
        tenantId,
        title: body.title,
        dueAt: body.dueAt ? new Date(body.dueAt) : null,
        customerId: body.customerId ?? null,
        assigneeId: body.assigneeId ?? user.id,
        createdById: user.id
      },
      include: TASK_INCLUDE
    });
    if (created.customerId) {
      await tx.activity.create({
        data: { tenantId, customerId: created.customerId, userId: user.id, type: "SYSTEM", content: `Task created: "${created.title}"` }
      });
    }
    return created;
  });
}

/** Update / complete / reassign. */
export async function updateTask(user: AuthUser, id: string, body: TaskPatchInput) {
  const task = await loadEditable(user, id);
  await assertAssignable(user, body.assigneeId);

  const { dueAt, done, ...rest } = body;
  return prisma.$transaction(async (tx) => {
    const u = await tx.task.update({
      where: { id: task.id },
      data: {
        ...rest,
        ...(dueAt !== undefined ? { dueAt: dueAt ? new Date(dueAt) : null } : {}),
        ...(done !== undefined ? { done, doneAt: done ? new Date() : null } : {})
      },
      include: TASK_INCLUDE
    });
    if (task.customerId && done !== undefined && done !== task.done) {
      await tx.activity.create({
        data: {
          tenantId: task.tenantId,
          customerId: task.customerId,
          userId: user.id,
          type: "SYSTEM",
          content: `Task ${done ? "completed" : "reopened"}: "${task.title}"`
        }
      });
    }
    return u;
  });
}

export async function deleteTask(user: AuthUser, id: string) {
  const task = await loadEditable(user, id);
  await prisma.task.delete({ where: { id: task.id } });
  return { ok: true };
}
