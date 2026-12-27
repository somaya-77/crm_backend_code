import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/notifications.controller";

const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.index));

export default r;