import express, { Router } from "express";
import * as webhookController from "../../controllers/webhook.controller";

const router = Router();

/**
 * @swagger
 * /webhooks/razorpay:
 *   post:
 *     tags: [Webhooks]
 *     summary: Razorpay webhook receiver
 *     description: |
 *       Raw JSON body required for signature verification.
 *       Handles payment captured/failed events for booking orders.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *     parameters:
 *       - in: header
 *         name: x-razorpay-signature
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Event acknowledged
 *       400:
 *         description: Invalid signature or payload
 */
router.post(
  "/razorpay",
  express.raw({ type: "application/json" }),
  webhookController.razorpayWebhook,
);

export default router;
