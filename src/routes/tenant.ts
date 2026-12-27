import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { ADMIN_ROLES, authenticate, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/tenant.controller";

// Router for /tenant
const r = Router();
r.use(authenticate, tenantGuard);

// ----- company settings -----
r.get("/", asyncHandler(c.getSettings));
r.patch("/", requireRole(...ADMIN_ROLES), asyncHandler(c.updateSettings));
r.post("/rotate-webhook-secret", requireRole(...ADMIN_ROLES), asyncHandler(c.rotateWebhookSecret));

// ----- audit log (company admin) -----
r.get("/audit-logs", requireRole(...ADMIN_ROLES), asyncHandler(c.auditLogs));

// ----- custom fields -----
r.get("/custom-fields", asyncHandler(c.listCustomFields));
r.post("/custom-fields", requireRole(...ADMIN_ROLES), asyncHandler(c.createCustomField));
r.delete("/custom-fields/:id", requireRole(...ADMIN_ROLES), asyncHandler(c.deleteCustomField));

// ----- pipeline stages -----
r.get("/stages", asyncHandler(c.listStages));
r.post("/stages", requireRole(...ADMIN_ROLES), asyncHandler(c.createStage));
// Declared BEFORE /stages/:id so "reorder" is never read as an id.
r.post("/stages/reorder", requireRole(...ADMIN_ROLES), asyncHandler(c.reorderStages));
r.patch("/stages/:id", requireRole(...ADMIN_ROLES), asyncHandler(c.updateStage));
r.delete("/stages/:id", requireRole(...ADMIN_ROLES), asyncHandler(c.deleteStage));


r.use(authenticate, tenantGuard, requireRole("COMPANY_ADMIN"));
export default r;
