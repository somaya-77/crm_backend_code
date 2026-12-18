import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { ADMIN_ROLES, authenticate, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/users.controller";

// Router for /users
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.list));
r.post("/", requireRole(...ADMIN_ROLES), asyncHandler(c.create));
r.patch("/:id", requireRole(...ADMIN_ROLES), asyncHandler(c.update));

export default r;
