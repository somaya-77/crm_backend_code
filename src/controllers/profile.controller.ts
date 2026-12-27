import type { Request, Response } from "express";
import { updateProfileBody, changePasswordBody } from "../utility/schema";
import * as service from "../services/profile.service";

export async function me(req: Request, res: Response) {
    const profile = await service.getMyProfile(req.user!);
    res.json({ profile });
}

export async function update(req: Request, res: Response) {
    const body = updateProfileBody.parse(req.body);
    const profile = await service.updateMyProfile(req.user!, body);
    res.json({ profile });
}

export async function changePassword(req: Request, res: Response) {
    const body = changePasswordBody.parse(req.body);
    const result = await service.changeMyPassword(
        req.user!,
        body.currentPassword,
        body.newPassword
    );
    res.json(result);
}