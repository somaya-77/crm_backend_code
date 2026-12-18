import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
// import { HttpError } from "../lib/http";
import { assertAssignable, dealScope, visibleOwnerIds } from "../lib/crm";
import { withStaleInfo } from "../lib/deals";
import { createDraftInvoiceForWonDeal } from "../lib/invoicing";
import { createStaleDealTasks } from "../lib/jobs";
import type { AuthUser } from "../middleware/auth";
import { MAX_DEALS, STAGE_SELECT } from "../utility/constance";
import type { DealCreateInput, DealListFilter, DealPatchInput } from "../utility/schema";
import { HttpError } from "../utility/types";


/**
 * Every deal carries: daysInStage, daysSinceContact, isStale, staleThresholdDays (see lib/stale.ts).
 * stale = "true" returns only the forgotten ones.
 */
export async function listDeals(user: AuthUser, filter: DealListFilter) {
  const where: Prisma.DealWhereInput = {
    ...(await dealScope(user)),
    ...(typeof filter.stageId === "string" ? { stageId: filter.stageId } : {}),
    ...(typeof filter.customerId === "string" ? { customerId: filter.customerId } : {})
  };
  const deals = await prisma.deal.findMany({
    where,
    include: {
      customer: { select: { id: true, fullName: true, tier: true } },
      owner: { select: { id: true, name: true } },
      stage: { select: STAGE_SELECT }
    },
    orderBy: { updatedAt: "desc" },
    take: MAX_DEALS
  });
  const enriched = await withStaleInfo(user.tenantId!, deals);
  return filter.stale === "true" ? enriched.filter((d) => d.isStale) : enriched;
}

/** Create follow-up tasks for forgotten deals NOW (the background job does the same hourly). */
export async function createStaleFollowUps(user: AuthUser) {
  return { created: await createStaleDealTasks(user.tenantId!) };
}

export async function getDealHistory(user: AuthUser, id: string) {
  const deal = await prisma.deal.findFirst({
    where: { id, ...(await dealScope(user)) },
    select: { id: true }
  });
  if (!deal) throw new HttpError(404, "Not found");
  return prisma.dealStageHistory.findMany({
    where: { dealId: deal.id, tenantId: user.tenantId! },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200
  });
}

export async function createDeal(user: AuthUser, body: DealCreateInput) {
  const tenantId = user.tenantId!;

  // the customer must be inside the user's own visibility (and not deleted)
  const owners = await visibleOwnerIds(user);
  const customer = await prisma.customer.findFirst({
    where: { id: body.customerId, tenantId, deletedAt: null, ...(owners ? { assignedAgentId: { in: owners } } : {}) }
  });
  if (!customer) throw new HttpError(404, "Customer not found");

  await assertAssignable(user, body.ownerId); // agents can only pick themselves

  const stage = body.stageId
    ? await prisma.pipelineStage.findFirst({ where: { id: body.stageId, tenantId } })
    : await prisma.pipelineStage.findFirst({ where: { tenantId }, orderBy: { order: "asc" } });
  if (!stage) throw new HttpError(400, "No pipeline stage configured");
  if (stage.isLost) throw new HttpError(400, "A deal cannot be created in a lost stage");

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const created = await tx.deal.create({
      data: {
        tenantId,
        title: body.title,
        value: body.value,
        customerId: customer.id,
        stageId: stage.id,
        ownerId: body.ownerId ?? user.id,
        expectedClose: body.expectedClose ? new Date(body.expectedClose) : null,
        stageChangedAt: now,
        closedAt: stage.isWon || stage.isLost ? now : null
      }
    });
    await tx.dealStageHistory.create({
      data: { tenantId, dealId: created.id, toStageId: stage.id, toName: stage.name, userId: user.id }
    });
    await tx.activity.create({
      data: { tenantId, customerId: customer.id, userId: user.id, type: "SYSTEM", content: `Deal "${created.title}" created in ${stage.name}` }
    });
    if (stage.isWon) await createDraftInvoiceForWonDeal(tx, created, user.id);
    return created;
  });
}

/** Update / move between stages. */
export async function updateDeal(user: AuthUser, id: string, body: DealPatchInput) {
  const tenantId = user.tenantId!;

  const deal = await prisma.deal.findFirst({
    where: { id, ...(await dealScope(user)) },
    include: { stage: { select: { id: true, name: true, isLost: true } } }
  });
  if (!deal) throw new HttpError(404, "Not found");

  if (body.ownerId !== undefined && user.role === "AGENT" && body.ownerId !== user.id) {
    throw new HttpError(403, "Agents cannot reassign deals");
  }
  await assertAssignable(user, body.ownerId);

  const { expectedClose, lostReason, stageId, ...rest } = body;

  let newStage: Awaited<ReturnType<typeof prisma.pipelineStage.findFirst>> = null;
  if (stageId && stageId !== deal.stageId) {
    newStage = await prisma.pipelineStage.findFirst({ where: { id: stageId, tenantId } });
    if (!newStage) throw new HttpError(400, "Invalid stage");
  }

  // why we lost is the most valuable sales data: it is mandatory when a deal enters a lost stage
  if (newStage?.isLost && !lostReason) throw new HttpError(400, "lostReason is required when marking a deal as lost");

  // a loss reason only makes sense on a lost deal
  const willBeLost = newStage ? newStage.isLost : deal.stage.isLost;
  if (lostReason && !willBeLost) throw new HttpError(400, "lostReason can only be set on a lost deal");

  const now = new Date();
  const data: Prisma.DealUncheckedUpdateInput = {
    ...rest,
    ...(expectedClose !== undefined ? { expectedClose: expectedClose ? new Date(expectedClose) : null } : {}),
    ...(newStage
      ? {
          stageId: newStage.id,
          stageChangedAt: now, // restarts the "days in stage" clock
          closedAt: newStage.isWon || newStage.isLost ? now : null, // re-opening a closed deal clears it
          lostReason: newStage.isLost ? lostReason ?? null : null
        }
      : lostReason !== undefined && deal.stage.isLost
        ? { lostReason }
        : {})
  };

  let draftInvoiceNumber: string | null = null;
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.deal.update({ where: { id: deal.id }, data });
    if (newStage) {
      await tx.dealStageHistory.create({
        data: {
          tenantId,
          dealId: deal.id,
          fromStageId: deal.stage.id,
          fromName: deal.stage.name,
          toStageId: newStage.id,
          toName: newStage.name,
          userId: user.id,
          spentSeconds: Math.max(0, Math.round((now.getTime() - deal.stageChangedAt.getTime()) / 1000))
        }
      });
      await tx.activity.create({
        data: {
          tenantId,
          customerId: deal.customerId,
          userId: user.id,
          type: "SYSTEM",
          content: `Deal "${deal.title}" moved from ${deal.stage.name} to ${newStage.name}`
        }
      });
      if (newStage.isWon) {
        draftInvoiceNumber = await createDraftInvoiceForWonDeal(tx, { ...u, tenantId, customerId: deal.customerId }, user.id);
      }
    }
    return u;
  });
  // draftInvoiceNumber is null unless the company enabled auto-invoicing and this move created one
  return { ...updated, draftInvoiceNumber };
}

export async function deleteDeal(user: AuthUser, id: string) {
  const deal = await prisma.deal.findFirst({ where: { id, ...(await dealScope(user)) } });
  if (!deal) throw new HttpError(404, "Not found");
  // agents may only delete deals they own; managers/admins any deal they can see
  if (user.role === "AGENT" && deal.ownerId !== user.id) throw new HttpError(403, "Forbidden");

  await prisma.$transaction([
    prisma.deal.delete({ where: { id: deal.id } }),
    prisma.activity.create({
      data: { tenantId: deal.tenantId, customerId: deal.customerId, userId: user.id, type: "SYSTEM", content: `Deal "${deal.title}" deleted` }
    })
  ]);
  return { ok: true };
}
