import express, { Router } from "express";
import { asyncHandler } from "../lib/http";
import { ADMIN_ROLES, authenticate, MANAGER_ROLES, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/customers.controller";

// Router for /customers: wiring only (middleware + controller).
const r = Router();
r.use(authenticate, tenantGuard);

// Fixed paths MUST be declared before "/:id", otherwise Express treats "trash" / "export" as an id.
r.get("/", asyncHandler(c.list));
r.get("/export", requireRole(...MANAGER_ROLES), asyncHandler(c.exportXlsx));
r.get("/template", requireRole(...MANAGER_ROLES), asyncHandler(c.template));
r.get("/trash", requireRole(...MANAGER_ROLES), asyncHandler(c.trash));

// The 5mb parser runs only AFTER authentication + role check; app.ts skips the global 100kb parser for this path.
r.post("/import", requireRole(...MANAGER_ROLES), express.json({ limit: "5mb" }), asyncHandler(c.importRows));
r.post("/bulk-assign", requireRole(...MANAGER_ROLES), asyncHandler(c.bulkAssign));

r.post("/", asyncHandler(c.create));
r.get("/:id", asyncHandler(c.getOne));
r.patch("/:id", asyncHandler(c.update));
r.post("/:id/whatsapp", asyncHandler(c.whatsapp));
r.delete("/:id", requireRole(...MANAGER_ROLES), asyncHandler(c.remove));
r.post("/:id/restore", requireRole(...MANAGER_ROLES), asyncHandler(c.restore));
r.delete("/:id/permanent", requireRole(...ADMIN_ROLES), asyncHandler(c.removePermanently));

export default r;
