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
 *       Order notes include bookingId, artistAmountInr, and platformFeeInr when created via Kalzo.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties: true
 *           example:
 *             event: payment.captured
 *             payload:
 *               payment:
 *                 entity:
 *                   id: pay_Nx8kLm2pQrStUv
 *                   order_id: order_Nx8kLm2pQrStUv
 *                   amount: 2550000
 *                   currency: INR
 *                   status: captured
 *                   notes:
 *                     bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                     artistAmountInr: "25000"
 *                     platformFeeInr: "500"
 *     parameters:
 *       - in: header
 *         name: x-razorpay-signature
 *         required: true
 *         schema: { type: string, example: "8f4e2b1c9d0a3e5f7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b" }
 *     responses:
 *       200:
 *         description: Event acknowledged
 *         content:
 *           application/json:
 *             examples:
 *               handled:
 *                 summary: Booking payment reconciled
 *                 value:
 *                   success: true
 *                   data:
 *                     ok: true
 *                     handled: true
 *                     bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *               ignored:
 *                 summary: Unknown order or unsupported event
 *                 value:
 *                   success: true
 *                   data:
 *                     ok: true
 *                     handled: false
 *       400:
 *         description: Invalid signature or payload
 */
router.post(
  "/razorpay",
  express.raw({ type: "application/json" }),
  webhookController.razorpayWebhook,
);

export default router;