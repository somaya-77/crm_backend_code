import type { Request, Response } from "express";
import * as service from "../services/deals.service";
import { dealCreate, dealPatch } from "../utility/schema";

export async function list(req: Request, res: Response) {
  res.json(await service.listDeals(req.user!, req.query));
}

export async function staleFollowUps(req: Request, res: Response) {
  res.json(await service.createStaleFollowUps(req.user!));
}

export async function history(req: Request, res: Response) {
  res.json(await service.getDealHistory(req.user!, req.params.id));
}

export async function create(req: Request, res: Response) {
  const body = dealCreate.parse(req.body);
  res.status(201).json(await service.createDeal(req.user!, body));
}

export async function update(req: Request, res: Response) {
  const body = dealPatch.parse(req.body);
  res.json(await service.updateDeal(req.user!, req.params.id, body));
}

export async function remove(req: Request, res: Response) {
  res.json(await service.deleteDeal(req.user!, req.params.id));
}
