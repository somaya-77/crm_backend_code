import type { Request, Response } from "express";
import * as service from "../services/activities.service";
import { activityCustomer, activityInput } from "../utility/schema";

export async function list(req: Request, res: Response) {
  const q = activityCustomer.parse(req.query);
  res.json(await service.listActivities(req.user!, q));
}

export async function create(req: Request, res: Response) {
  const body = activityInput.parse(req.body);
  res.status(201).json(await service.createActivity(req.user!, body));
}
