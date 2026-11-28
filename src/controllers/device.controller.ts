import type { Request, Response } from "express";
import { z } from "zod";
import * as deviceService from "../services/device.service";
import { ApiError } from "../utils/apiError";
import { sendSuccess } from "../utils/response";

const registerSchema = z.object({
  token: z.string().trim().min(10).max(4096),
  platform: z.enum(["web", "android", "ios"]).default("web"),
});

/** POST /devices — register / refresh FCM token for the logged-in user */
export async function registerDevice(req: Request, res: Response) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "token is required");
  }

  console.log("[devices] POST /devices register", {
    userId: req.user!.id,
    email: (req.user as { email?: string } | undefined)?.email,
    platform: parsed.data.platform,
    tokenPreview: `${parsed.data.token.slice(0, 12)}…${parsed.data.token.slice(-6)}`,
  });

  const device = await deviceService.upsertDeviceToken({
    userId: req.user!.id,
    token: parsed.data.token,
    platform: parsed.data.platform,
  });

  console.log("[devices] saved", {
    deviceId: device.id,
    userId: device.userId,
    platform: device.platform,
  });

  sendSuccess(res, {
    message: "Device registered for notifications.",
    device: {
      id: device.id,
      platform: device.platform,
      updatedAt: device.updatedAt.toISOString(),
    },
  });
}

/** DELETE /devices — remove an FCM token (logout / revoke) */
export async function unregisterDevice(req: Request, res: Response) {
  const token = String(req.body?.token ?? "").trim();
  if (!token) throw new ApiError(400, "token is required");
  await deviceService.removeDeviceToken(req.user!.id, token);
  sendSuccess(res, { message: "Device unregistered." });
}
