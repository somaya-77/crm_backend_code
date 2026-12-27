import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { HttpError } from "../utility/types";
import type { AuthUser } from "../middleware/auth";

export async function getMyProfile(user: AuthUser) {
    const me = await prisma.user.findUnique({
        where: { id: user.id },
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            commissionRate: true,
            createdAt: true,
            tenant: {
                select: { id: true, name: true, slug: true, logoUrl: true },
            },
            manager: {
                select: { id: true, name: true, email: true },
            },
        },
    });

    if (!me) throw new HttpError(404, "User not found");
    return me;
}

export async function updateMyProfile(user: AuthUser, data: { name: string }) {
    return prisma.user.update({
        where: { id: user.id },
        data: { name: data.name },
        select: {
            id: true,
            name: true,
            email: true,
            role: true,
            isActive: true,
            commissionRate: true,
            createdAt: true,
        },
    });
}

export async function changeMyPassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string
) {
    const record = await prisma.user.findUnique({
        where: { id: user.id },
        select: { id: true, passwordHash: true },
    });
    if (!record) throw new HttpError(404, "User not found");

    const valid = await bcrypt.compare(currentPassword, record.passwordHash);
    if (!valid) throw new HttpError(400, "Current password is incorrect");

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
    });

    return { ok: true };
}