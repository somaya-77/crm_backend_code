import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate } from "../middleware/auth";
import * as c from "../controllers/auth.controller";

// Router for /auth
const r = Router();

r.post("/login", asyncHandler(c.login));
r.get("/me", authenticate, asyncHandler(c.me));
r.post("/change-password", authenticate, asyncHandler(c.changePassword));

export default r;
