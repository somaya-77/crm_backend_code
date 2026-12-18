import type { Request, Response } from "express";
import { sendMessageBody } from "../utility/schema";
import * as service from "../services/messages.service";

// Send Message
export async function send(req: Request, res: Response) {
  const body = sendMessageBody.parse(req.body);
  const { ok, message } = await service.sendMessage(req.user!, body);
  res.status(ok ? 200 : 502).json(message);
}
