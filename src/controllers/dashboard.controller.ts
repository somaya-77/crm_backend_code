import type { Request, Response } from "express";
import { getDashboardData } from "../services/dashboard.service";

// Controller: reads the request, calls the service, writes the response. No business logic here.
export async function getDashboard(req: Request, res: Response) {
  res.json(await getDashboardData(req.user!));
}
