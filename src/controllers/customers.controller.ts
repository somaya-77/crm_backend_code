import { XLSX_MIME } from "../utility/constance";
import type { Request, Response } from "express";
import { bulkAssignBody, customerInput, importBody, whatsappBody } from "../utility/schema";
import * as service from "../services/customers.service";
import { buildExportWorkbook, buildTemplateWorkbook } from "../services/customers.excel";


// Controller layer: validate input, call the service, write the response. No business rules here.

export async function list(req: Request, res: Response) {
    res.json(await service.listCustomers(req.user!, req.query));
}

export async function trash(req: Request, res: Response) {
    res.json(await service.listTrash(req.user!, req.query));
}

export async function exportXlsx(req: Request, res: Response) {
    const rows = await service.getExportRows(req.user!, req.query);
    const wb = buildExportWorkbook(rows);
    res.setHeader("Content-Type", XLSX_MIME);
    res.setHeader("Content-Disposition", `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
}

export async function template(_req: Request, res: Response) {
    const wb = buildTemplateWorkbook();
    res.setHeader("Content-Type", XLSX_MIME);
    res.setHeader("Content-Disposition", 'attachment; filename="customers-template.xlsx"');
    await wb.xlsx.write(res);
    res.end();
}

export async function importRows(req: Request, res: Response) {
    const { rows } = importBody.parse(req.body);
    res.json(await service.importCustomers(req.user!, rows));
}

export async function bulkAssign(req: Request, res: Response) {
    const body = bulkAssignBody.parse(req.body);
    res.json(await service.bulkAssign(req.user!, body.customerIds, body.agentId));
}

export async function create(req: Request, res: Response) {
    const body = customerInput.parse(req.body);
    res.status(201).json(await service.createCustomer(req.user!, body));
}

export async function getOne(req: Request, res: Response) {
    res.json(await service.getCustomer(req.user!, req.params.id));
}

export async function update(req: Request, res: Response) {
    const body = customerInput.partial().parse(req.body);
    res.json(await service.updateCustomer(req.user!, req.params.id, body));
}

export async function whatsapp(req: Request, res: Response) {
    const body = whatsappBody.parse(req.body ?? {});
    res.json(await service.openWhatsapp(req.user!, req.params.id, body));
}

export async function remove(req: Request, res: Response) {
    res.json(await service.softDeleteCustomer(req.user!, req.params.id));
}

export async function restore(req: Request, res: Response) {
    res.json(await service.restoreCustomer(req.user!, req.params.id));
}

export async function removePermanently(req: Request, res: Response) {
    res.json(await service.permanentDeleteCustomer(req.user!, req.params.id));
}