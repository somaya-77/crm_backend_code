import type { Request, Response, NextFunction } from "express";
import { HttpError } from "../utility/types";

export type Role = "SUPER_ADMIN" | "COMPANY_ADMIN" | "TEAM_MANAGER" | "SALES_AGENT";

export function requireRole(...allowed: Role[]) {
    return (req: Request, _res: Response, next: NextFunction) => {
        const user = req.user;
        if (!user) return next(new HttpError(401, "Unauthorized"));
        if (user.role === "SUPER_ADMIN" || allowed.includes(user.role as Role)) {
            return next();
        }
        return next(new HttpError(403, "Forbidden: insufficient permissions"));
    };
}