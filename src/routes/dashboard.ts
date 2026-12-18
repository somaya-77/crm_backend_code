import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import { getDashboard } from "../controllers/dashboard.controller";

// Router for /dashboard: wiring only (middleware + controller)
const r = Router();
r.use(authenticate, tenantGuard);
r.get("/", asyncHandler(getDashboard));

export default r;
