import jwt from "jsonwebtoken";
import { config } from "../config";
import { Role } from "@prisma/client";
import { NextFunction, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { HttpError } from "../utility/types";

export interface AuthUser {
  id: string;
  tenantId: string | null;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser) {
  return jwt.sign(user, config.jwtSecret, { expiresIn: "5d" });
}

/** Expects "Authorization: Bearer <jwt>". Role / tenant / isActive are always re-read from the DB. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw new HttpError(401, "Missing token");
    const token = header.slice(7);

    let payload: AuthUser;
    try {
      payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] }) as AuthUser;
    } catch {
      throw new HttpError(401, "Invalid or expired token");
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { id: true, tenantId: true, role: true, isActive: true }
    });
    if (!dbUser || !dbUser.isActive) throw new HttpError(401, "Account disabled");

    req.user = { id: dbUser.id, tenantId: dbUser.tenantId, role: dbUser.role };
    next();
  } catch (e) {
    next(e);
  }
}

export const requireRole =
  (...roles: Role[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new HttpError(403, "Forbidden"));
    next();
  };

/** Every tenant-scoped route goes through this: user must belong to an ACTIVE, non-expired tenant. */
export async function tenantGuard(req: Request, _res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user?.tenantId) throw new HttpError(403, "Tenant account required");

    const tenant = await prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { status: true, subscriptionEndsAt: true }
    });
    if (!tenant) throw new HttpError(403, "Tenant not found");
    if (tenant.status !== "ACTIVE") throw new HttpError(403, "Subscription suspended");

    if (tenant.subscriptionEndsAt && tenant.subscriptionEndsAt.getTime() < Date.now()) {
      throw new HttpError(403, "Subscription expired");
    }

    next();
  } catch (e) {
    next(e);
  }
}

export const ADMIN_ROLES: Role[] = ["COMPANY_ADMIN"];
export const MANAGER_ROLES: Role[] = ["COMPANY_ADMIN", "MANAGER"];

