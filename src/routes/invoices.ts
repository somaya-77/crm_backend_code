import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, MANAGER_ROLES, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/invoices.controller";

// Router for /invoices
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.list));
r.get("/:id", asyncHandler(c.getOne));
r.post("/", asyncHandler(c.create));
r.patch("/:id", asyncHandler(c.changeStatus));
r.delete("/:id", requireRole(...MANAGER_ROLES), asyncHandler(c.remove));

export default r;
