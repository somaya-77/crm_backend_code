import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/activities.controller";

// Mounted at /api/v1/activities  (tasks live in routes/tasks.ts)
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.list));
r.post("/", asyncHandler(c.create));

export default r;
