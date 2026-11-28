import { Router } from "express";
import * as deviceController from "../../controllers/device.controller";
import { authenticate } from "../../middleware/common.middleware";

const router = Router();
const authed = [authenticate] as const;

/**
 * @swagger
 * /devices:
 *   post:
 *     tags: [Notifications]
 *     summary: Register FCM device token (push only)
 *     security: [{ bearerAuth: [] }]
 */
router.post("/devices", ...authed, deviceController.registerDevice);

/**
 * @swagger
 * /devices:
 *   delete:
 *     tags: [Notifications]
 *     summary: Unregister FCM device token
 *     security: [{ bearerAuth: [] }]
 */
router.delete("/devices", ...authed, deviceController.unregisterDevice);

export default router;
