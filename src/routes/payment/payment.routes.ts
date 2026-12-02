import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as paymentController from "../../controllers/payment.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";

const router = Router();
const customerOnly = [authenticate, authorize(ROLES.CUSTOMER)] as const;

const uuidParam = z.object({ id: z.uuid("Must be a valid UUID") });

function validateParams(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new ApiError(400, issue?.message ?? "Invalid path params");
    }
    Object.assign(req.params, result.data);
    next();
  };
}

/**
 * @swagger
 * /bookings/{id}/payment/order:
 *   post:
 *     tags: [Payments]
 *     summary: Create Razorpay order for a booking (idempotent)
 *     description: |
 *       Call after POST /bookings. Pass `Idempotency-Key` header (8–128 chars).
 *       Repeating the same key returns the same order — no duplicate charges.
 *       If the booking already has an open order, that order is reused.
 *       **amountInr** in the response is **customerPaysInr** (artist amountInr + platformFeeInr), in paise for Checkout.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Booking.id UUID — same id from POST /bookings
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *       - in: header
 *         name: Idempotency-Key
 *         required: true
 *         schema: { type: string, minLength: 8, maxLength: 128, example: "pay-bk-a1b2-20261120-v1" }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               idempotencyKey: { type: string, description: Alternative to header }
 *           example:
 *             idempotencyKey: "pay-bk-a1b2-20261120-v1"
 *     responses:
 *       201:
 *         description: New Razorpay order created
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Razorpay order created."
 *                 bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                 amountInr: 25500
 *                 amountPaise: 2550000
 *                 currency: INR
 *                 keyId: rzp_test_KalzoKey
 *                 orderId: order_Nx8kLm2pQrStUv
 *                 paymentStatus: created
 *                 reused: false
 *       200:
 *         description: Existing order reused (idempotent) or already paid
 *         content:
 *           application/json:
 *             examples:
 *               reused:
 *                 summary: Same Idempotency-Key — existing order
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Existing Razorpay order returned (idempotent)."
 *                     bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                     amountInr: 25500
 *                     amountPaise: 2550000
 *                     orderId: order_Nx8kLm2pQrStUv
 *                     reused: true
 *                     paymentStatus: created
 *               alreadyPaid:
 *                 summary: Booking already paid
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Booking is already paid."
 *                     reused: true
 *                     alreadyPaid: true
 *                     bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                     amountInr: 25500
 *                     paymentStatus: paid
 *                     keyId: null
 *                     orderId: order_Nx8kLm2pQrStUv
 *                     booking:
 *                       amountInr: 25000
 *                       platformFeeInr: 500
 *                       customerPaysInr: 25500
 *                       paymentStatus: paid
 *       400:
 *         description: Not payable / missing Idempotency-Key
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 *       409:
 *         description: Idempotency key conflict or already paid
 *       503:
 *         description: Razorpay keys not configured
 */
router.post(
  "/bookings/:id/payment/order",
  ...customerOnly,
  validateParams(uuidParam),
  paymentController.createPaymentOrder,
);

/**
 * @swagger
 * /bookings/{id}/payment/verify:
 *   post:
 *     tags: [Payments]
 *     summary: Verify Razorpay payment signature and mark booking paid
 *     description: |
 *       After Checkout success, send order/payment/signature.
 *       Safe to retry — already-paid with the same payment returns 200.
 *       Patron was charged customerPaysInr (amountInr + platformFeeInr).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [razorpay_order_id, razorpay_payment_id, razorpay_signature]
 *             properties:
 *               razorpay_order_id: { type: string }
 *               razorpay_payment_id: { type: string }
 *               razorpay_signature: { type: string }
 *           example:
 *             razorpay_order_id: order_Nx8kLm2pQrStUv
 *             razorpay_payment_id: pay_Nx8kLm2pQrStUv
 *             razorpay_signature: b4e2f8910c3d5a7e6f8091a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2
 *     responses:
 *       200:
 *         description: Payment verified (or already verified)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Payment verified. Booking is paid."
 *                 alreadyPaid: false
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   amountInr: 25000
 *                   platformFeeInr: 500
 *                   customerPaysInr: 25500
 *                   totalPaidInr: 25500
 *                   paymentStatus: paid
 *                   status: pending
 *                   razorpayOrderId: order_Nx8kLm2pQrStUv
 *                   razorpayPaymentId: pay_Nx8kLm2pQrStUv
 *                   paidAt: "2026-11-20T10:15:00.000Z"
 *       400:
 *         description: Invalid signature or body
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 *       409:
 *         description: Already paid with a different payment
 */
router.post(
  "/bookings/:id/payment/verify",
  ...customerOnly,
  validateParams(uuidParam),
  paymentController.verifyPayment,
);

/**
 * @swagger
 * /bookings/{id}/payment:
 *   get:
 *     tags: [Payments]
 *     summary: Get payment status for a booking
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     responses:
 *       200:
 *         description: Payment status
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                 amountInr: 25000
 *                 paymentStatus: paid
 *                 razorpayOrderId: order_Nx8kLm2pQrStUv
 *                 razorpayPaymentId: pay_Nx8kLm2pQrStUv
 *                 paidAt: "2026-11-20T10:15:00.000Z"
 *                 booking:
 *                   amountInr: 25000
 *                   platformFeeInr: 500
 *                   customerPaysInr: 25500
 *                   totalPaidInr: 25500
 *                   paymentStatus: paid
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 */
router.get(
  "/bookings/:id/payment",
  ...customerOnly,
  validateParams(uuidParam),
  paymentController.getPayment,
);

/**
 * @swagger
 * /bookings/{id}/payment/fail:
 *   post:
 *     tags: [Payments]
 *     summary: Mark an open Razorpay payment attempt as failed/cancelled
 *     description: |
 *       Call when Checkout is dismissed or fails so the next Pay click creates a fresh order.
 *       Reconciles with Razorpay first to avoid losing a payment that already succeeded.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               orderId: { type: string }
 *               razorpay_order_id: { type: string }
 *           example:
 *             razorpay_order_id: order_Nx8kLm2pQrStUv
 *     responses:
 *       200:
 *         description: Attempt marked failed, or already paid after reconciliation
 *         content:
 *           application/json:
 *             examples:
 *               cleared:
 *                 summary: Checkout abandoned — ready for new order
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Payment attempt cleared. Ready for a new order."
 *                     alreadyPaid: false
 *                     paymentStatus: unpaid
 *                     booking:
 *                       id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                       paymentStatus: unpaid
 *                       razorpayOrderId: null
 *               reconciledPaid:
 *                 summary: Razorpay had already captured payment
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Payment was already captured."
 *                     alreadyPaid: true
 *                     paymentStatus: paid
 *                     booking:
 *                       paymentStatus: paid
 *                       amountInr: 25000
 *                       platformFeeInr: 500
 *                       customerPaysInr: 25500
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 */
router.post(
  "/bookings/:id/payment/fail",
  ...customerOnly,
  validateParams(uuidParam),
  paymentController.failPaymentAttempt,
);

export default router;