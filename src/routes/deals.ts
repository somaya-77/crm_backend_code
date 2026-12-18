import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, MANAGER_ROLES, requireRole, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/deals.controller";

// Router for /deals
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.list));
r.post("/stale/follow-ups", requireRole(...MANAGER_ROLES), asyncHandler(c.staleFollowUps));
r.get("/:id/history", asyncHandler(c.history));
r.post("/", asyncHandler(c.create));
r.patch("/:id", asyncHandler(c.update));
r.delete("/:id", asyncHandler(c.remove));

export default r;
