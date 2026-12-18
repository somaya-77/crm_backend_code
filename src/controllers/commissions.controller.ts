import type { Request, Response } from "express";
import { monthQuery } from "../utility/schema";
import * as service from "../services/commissions.service";


export async function summary(req: Request, res: Response) {
  const { month } = monthQuery.parse(req.query);
  res.json(await service.getSummary(req.user!, month));
}

export async function sellerInvoices(req: Request, res: Response) {
  const { month } = monthQuery.parse(req.query);
  res.json(await service.getSellerInvoices(req.user!, req.params.userId, month));
}
