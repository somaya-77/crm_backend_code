import type { Request, Response } from "express";
import * as service from "../services/notifications.service";

export async function index(req: Request, res: Response) {
    const notifications = await service.listNotifications(req.user!);
    res.json({ notifications });
}