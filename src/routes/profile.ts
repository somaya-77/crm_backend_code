import { Router } from "express";
import { asyncHandler } from "../lib/http";
import { authenticate } from "../middleware/auth";
import * as c from "../controllers/profile.controller";

const r = Router();
r.use(authenticate); 

r.get("/", asyncHandler(c.me));
r.patch("/", asyncHandler(c.update));
r.post("/password", asyncHandler(c.changePassword));

export default r;