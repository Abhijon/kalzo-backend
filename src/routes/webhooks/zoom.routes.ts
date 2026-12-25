import express, { Router } from "express";
import * as webhookController from "../../controllers/webhook.controller";

const router = Router();

/**
 * @swagger
 * /webhooks/zoom:
 *   post:
 *     tags: [Webhooks]
 *     summary: Zoom webhook receiver
 *     description: |
 *       Raw JSON body required for signature verification (x-zm-signature, x-zm-request-timestamp).
 *       endpoint.url_validation returns the plainToken and encryptedToken Zoom expects.
 *       meeting.ended marks the Kalzo call as completed once its booked time is over;
 *       before that the call stays confirmed so both people can rejoin.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *           example:
 *             event: meeting.ended
 *             payload:
 *               object:
 *                 id: 85746321098
 *     responses:
 *       200:
 *         description: Event acknowledged (or URL validation response)
 *         content:
 *           application/json:
 *             examples:
 *               validation:
 *                 summary: endpoint.url_validation
 *                 value:
 *                   plainToken: qgg8vlvZRS6UYooatFL8Aw
 *                   encryptedToken: 23a89b634c017e5364a1c8d9c8ea909b60dd5599e2bb04bb1558d9c3a121faa5
 *               ack:
 *                 summary: Other events
 *                 value:
 *                   ok: true
 *       401:
 *         description: Invalid signature
 *       503:
 *         description: "ZOOM_WEBHOOK_SECRET not set (code: ZOOM_NOT_CONFIGURED)"
 */
router.post(
  "/zoom",
  express.raw({ type: "application/json" }),
  webhookController.zoomWebhook,
);

export default router;
