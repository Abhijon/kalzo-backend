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
 *     description: |
 *       Upserts the FCM token for the logged-in user. Call after login and whenever the token refreshes.
 *       Used for booking, chat, and other push notifications — not for in-app notification history.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *                 minLength: 10
 *                 maxLength: 4096
 *                 description: FCM registration token from the client SDK
 *                 example: "fK7xY2mN9pQ3rS8tU1vW4yZ6aB0cD5eF8gH1iJ2kL3mN4oP5qR6sT7uV8wX9yZ0"
 *               platform:
 *                 type: string
 *                 enum: [web, android, ios]
 *                 default: web
 *                 example: android
 *           examples:
 *             android:
 *               summary: Android FCM token
 *               value:
 *                 token: "fK7xY2mN9pQ3rS8tU1vW4yZ6aB0cD5eF8gH1iJ2kL3mN4oP5qR6sT7uV8wX9yZ0"
 *                 platform: android
 *             web:
 *               summary: Web push token
 *               value:
 *                 token: "dGhpcy1pcy1hLXdlYi1mY20tdG9rZW4tZXhhbXBsZQ"
 *                 platform: web
 *     responses:
 *       200:
 *         description: Device registered or token refreshed
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Device registered for notifications.
 *                 device:
 *                   id: device-uuid-1
 *                   platform: android
 *                   updatedAt: "2026-03-10T08:00:00.000Z"
 *       400:
 *         description: Invalid or missing token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: token is required }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/devices", ...authed, deviceController.registerDevice);

/**
 * @swagger
 * /devices:
 *   delete:
 *     tags: [Notifications]
 *     summary: Unregister FCM device token
 *     description: Removes the token on logout or when push is disabled. Stops push to that device only.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [token]
 *             properties:
 *               token:
 *                 type: string
 *                 example: "fK7xY2mN9pQ3rS8tU1vW4yZ6aB0cD5eF8gH1iJ2kL3mN4oP5qR6sT7uV8wX9yZ0"
 *           example:
 *             token: "fK7xY2mN9pQ3rS8tU1vW4yZ6aB0cD5eF8gH1iJ2kL3mN4oP5qR6sT7uV8wX9yZ0"
 *     responses:
 *       200:
 *         description: Token removed
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Device unregistered.
 *       400:
 *         description: Missing token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: token is required }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.delete("/devices", ...authed, deviceController.unregisterDevice);

export default router;