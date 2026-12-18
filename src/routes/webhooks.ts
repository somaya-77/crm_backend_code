import { Router } from "express";
import { asyncHandler } from "../lib/http";
import * as c from "../controllers/webhooks.controller";

// Router for /webhooks (no JWT: authenticated by the per-company secret header)
const r = Router();

r.post("/invoices/:slug", asyncHandler(c.invoice));

export default r;
