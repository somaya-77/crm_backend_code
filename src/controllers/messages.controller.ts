import type { Request, Response } from "express";
import { sendMessageBody } from "../utility/schema";
import * as service from "../services/messages.service";

// Send Message
export async function send(req: Request, res: Response) {
  const body = sendMessageBody.parse(req.body);
  const { ok, message } = await service.sendMessage(req.user!, body);
  res.status(ok ? 200 : 502).json(message);
}

export async function threads(req: Request, res: Response) {
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const data = await service.listThreads(req.user!, q);
  res.json({ threads: data });
}

export async function byCustomer(req: Request, res: Response) {
  const data = await service.listCustomerMessages(req.user!, req.params.customerId);
  res.json(data);
}

export async function templates(req: Request, res: Response) {
  const data = await service.listTemplates(req.user!);
  res.json({ templates: data });
}