import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/tasks.controller";

// Router for /tasks
const r = Router();
r.use(authenticate, tenantGuard);

r.get("/", asyncHandler(c.list));
r.post("/", asyncHandler(c.create));
r.patch("/:id", asyncHandler(c.update));
r.delete("/:id", asyncHandler(c.remove));

export default r;
