import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, MANAGER_ROLES, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/templates.controller";

// Router for /templates : reusable message texts for the WhatsApp / SMS buttons.
// Placeholders: {{name}} {{company}} {{agent}} {{tenant}}   (rendered by POST /customers/:id/whatsapp)
const r = Router();
r.use(authenticate, tenantGuard);

// everyone can list (agents pick a template), only managers/admins edit
r.get("/", asyncHandler(c.list));
r.post("/", requireRole(...MANAGER_ROLES), asyncHandler(c.create));
r.patch("/:id", requireRole(...MANAGER_ROLES), asyncHandler(c.update));
r.delete("/:id", requireRole(...MANAGER_ROLES), asyncHandler(c.remove));

export default r;
