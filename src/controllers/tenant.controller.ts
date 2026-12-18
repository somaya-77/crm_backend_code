import type { Request, Response } from "express";
import * as service from "../services/tenant.service";
import { auditQuery, customFieldBody, reorderBody, stageCreateBody, stagePatchBody, updateBody } from "../utility/schema";


// ----- settings -----
export async function getSettings(req: Request, res: Response) {
  res.json(await service.getSettings(req.user!));
}

export async function updateSettings(req: Request, res: Response) {
  const body = updateBody.parse(req.body);
  res.json(await service.updateSettings(req.user!, body));
}

export async function rotateWebhookSecret(req: Request, res: Response) {
  res.json(await service.rotateWebhookSecret(req.user!));
}

// ----- audit log -----
export async function auditLogs(req: Request, res: Response) {
  const q = auditQuery.parse(req.query);
  res.json(await service.listAuditLogs(req.user!, q));
}

// ----- custom fields -----
export async function listCustomFields(req: Request, res: Response) {
  res.json(await service.listCustomFields(req.user!));
}

export async function createCustomField(req: Request, res: Response) {
  const body = customFieldBody.parse(req.body);
  res.status(201).json(await service.createCustomField(req.user!, body));
}

export async function deleteCustomField(req: Request, res: Response) {
  res.json(await service.deleteCustomField(req.user!, req.params.id));
}

// ----- stages -----
export async function listStages(req: Request, res: Response) {
  res.json(await service.listStages(req.user!));
}

export async function createStage(req: Request, res: Response) {
  const body = stageCreateBody.parse(req.body);
  res.status(201).json(await service.createStage(req.user!, body));
}

export async function reorderStages(req: Request, res: Response) {
  const { ids } = reorderBody.parse(req.body);
  res.json(await service.reorderStages(req.user!, ids));
}

export async function updateStage(req: Request, res: Response) {
  const body = stagePatchBody.parse(req.body);
  res.json(await service.updateStage(req.user!, req.params.id, body));
}

export async function deleteStage(req: Request, res: Response) {
  res.json(await service.deleteStage(req.user!, req.params.id));
}
