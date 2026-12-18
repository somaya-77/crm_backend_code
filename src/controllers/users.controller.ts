import type { Request, Response } from "express";
import * as service from "../services/users.service";
import { createUserBody, patchUserBody } from "../utility/schema";



export async function list(req: Request, res: Response) {
  res.json(await service.listUsers(req.user!));
}

export async function create(req: Request, res: Response) {
  const body = createUserBody.parse(req.body);
  res.status(201).json(await service.createUser(req.user!, body));
}

export async function update(req: Request, res: Response) {
  const body = patchUserBody.parse(req.body);
  res.json(await service.updateUser(req.user!, req.params.id, body));
}
