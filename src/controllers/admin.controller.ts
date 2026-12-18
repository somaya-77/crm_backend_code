import type { Request, Response } from "express";
import * as service from "../services/admin.service";
import { planInput, tenantCreateInput, tenantPatchInput } from "../utility/schema";

export async function listPlans(_req: Request, res: Response) {
  res.json(await service.listPlans());
}

export async function updatePlan(req: Request, res: Response) {
  const body = planInput.parse(req.body);
  res.json(await service.updatePlan(req.params.id, body));
}

export async function stats(_req: Request, res: Response) {
  res.json(await service.getStats());
}

export async function listTenants(_req: Request, res: Response) {
  res.json(await service.listTenants());
}

export async function createTenant(req: Request, res: Response) {
  const body = tenantCreateInput.parse(req.body);
  res.status(201).json(await service.createTenant(body));
}

export async function updateTenant(req: Request, res: Response) {
  const body = tenantPatchInput.parse(req.body);
  res.json(await service.updateTenant(req.params.id, body));
}

export async function rotateWebhookSecret(req: Request, res: Response) {
  res.json(await service.rotateWebhookSecret(req.params.id));
}
