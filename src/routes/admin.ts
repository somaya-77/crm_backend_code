import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, requireRole } from "../middleware/auth";
import * as c from "../controllers/admin.controller";

// Router for /admin (super admin only)
const r = Router();
r.use(authenticate, requireRole("SUPER_ADMIN"));

r.get("/plans", asyncHandler(c.listPlans));
r.patch("/plans/:id", asyncHandler(c.updatePlan));

r.get("/stats", asyncHandler(c.stats));

r.get("/tenants", asyncHandler(c.listTenants));
r.post("/tenants", asyncHandler(c.createTenant));
r.patch("/tenants/:id", asyncHandler(c.updateTenant));
r.post("/tenants/:id/rotate-webhook-secret", asyncHandler(c.rotateWebhookSecret));

export default r;
