import type { Request, Response } from "express";
import { webhooksPayload } from "../utility/schema";
import * as service from "../services/webhooks.service";

/**
 * Invoicing-system webhook, one URL per company:
 *   POST /api/v1/webhooks/invoices/:slug
 *   Header: x-webhook-secret: <company webhook secret> (Settings -> Integrations)
 * Credentials are checked BEFORE the body is parsed, same order as before the split.
 */
export async function invoice(req: Request, res: Response) {
  const tenant = await service.authenticateWebhook(req.params.slug, req.headers["x-webhook-secret"]);
  const body = webhooksPayload.parse(req.body);
  res.json(await service.receiveInvoice(tenant, body));
}
