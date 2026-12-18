import type { Request, Response } from "express";
import * as service from "../services/invoices.service";
import { createInvoiceBody, listInvoiceQuery, statusInvoiceBody } from "../utility/schema";

// List Invoices
export async function list(req: Request, res: Response) {
  const q = listInvoiceQuery.parse(req.query);
  res.json(await service.listInvoices(req.user!, q));
}

export async function getOne(req: Request, res: Response) {
  res.json(await service.getInvoice(req.user!, req.params.id));
}

export async function create(req: Request, res: Response) {
  const body = createInvoiceBody.parse(req.body);
  res.status(201).json(await service.createInvoice(req.user!, body));
}

export async function changeStatus(req: Request, res: Response) {
  const { status } = statusInvoiceBody.parse(req.body);
  res.json(await service.changeInvoiceStatus(req.user!, req.params.id, status));
}

export async function remove(req: Request, res: Response) {
  res.json(await service.deleteInvoice(req.user!, req.params.id));
}
