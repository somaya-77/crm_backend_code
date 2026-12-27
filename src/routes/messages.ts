import { Router } from "express";
import rateLimit from "express-rate-limit";
import { asyncHandler } from "../lib/http";
import { authenticate, tenantGuard } from "../middleware/auth";
import * as c from "../controllers/messages.controller";

// Router for /messages
const r = Router();
r.use(authenticate, tenantGuard);

// 20 messages / minute / user. Runs after authenticate, so req.user always exists.
const sendLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user!.id
});

r.post("/send", sendLimiter, asyncHandler(c.send));
r.get("/threads", asyncHandler(c.threads));
r.get("/templates", asyncHandler(c.templates));
r.get("/customer/:customerId", asyncHandler(c.byCustomer));
r.post("/send", sendLimiter, asyncHandler(c.send));

export default r;
