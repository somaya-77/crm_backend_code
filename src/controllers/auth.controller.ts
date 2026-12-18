import type { Request, Response } from "express";
import * as service from "../services/auth.service";
import { loginInput, changePasswordBody } from "../utility/schema";


export async function login(req: Request, res: Response) {
  const { email, password } = loginInput.parse(req.body);
  res.json(await service.login(email, password));
}

export async function me(req: Request, res: Response) {
  res.json(await service.getProfile(req.user!.id));
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
  res.json(await service.changePassword(req.user!.id, currentPassword, newPassword));
}
