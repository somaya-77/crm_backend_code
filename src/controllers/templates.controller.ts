import type { Request, Response } from "express";
import { templateInput } from "../utility/schema";
import * as service from "../services/templates.service";

// List of templates
export async function list(req: Request, res: Response) {
  res.json(await service.listTemplates(req.user!.tenantId!));
}

// Create template
export async function create(req: Request, res: Response) {
  const body = templateInput.parse(req.body);
  res.status(201).json(await service.createTemplate(req.user!.tenantId!, body));
}

// Update template
export async function update(req: Request, res: Response) {
  const body = templateInput.partial().parse(req.body);
  res.json(await service.updateTemplate(req.user!.tenantId!, req.params.id, body));
}

// Remove
export async function remove(req: Request, res: Response) {
  res.json(await service.deleteTemplate(req.user!.tenantId!, req.params.id));
}
