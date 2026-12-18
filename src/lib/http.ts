import { ZodError } from "zod";
import { HttpError } from "../utility/types";
import { NextFunction, Request, RequestHandler, Response } from "express";


export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
    (req, res, next) =>
      fn(req, res, next).catch(next);

export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  // response already started (e.g. a streaming Excel export failed midway): let Express close it
  if (res.headersSent) return next(err);

  if (err instanceof ZodError) {
    return res.status(400).json({ error: "Validation failed", details: err.flatten() });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message });
  }
  const e = err as { code?: string; type?: string };
  // body-parser errors
  if (e?.type === "entity.too.large") return res.status(413).json({ error: "Request body too large" });
  if (e?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON body" });
  // prisma
  if (e?.code === "P2002") return res.status(409).json({ error: "Already exists (duplicate value)" });
  if (e?.code === "P2003") return res.status(409).json({ error: "This record is still referenced by other records" });
  if (e?.code === "P2025") return res.status(404).json({ error: "Not found" });

  console.error(err);
  return res.status(500).json({ error: "Internal server error" });
}
