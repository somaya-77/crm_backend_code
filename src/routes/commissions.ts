import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/commissions.controller";

// Router for /commissions
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.summary));
r.get("/:userId/invoices", asyncHandler(c.sellerInvoices));

export default r;
