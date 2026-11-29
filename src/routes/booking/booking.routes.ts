import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as bookingController from "../../controllers/booking.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();
const customerOnly = [authenticate, authorize(ROLES.CUSTOMER)] as const;
const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;
const authed = [authenticate] as const;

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

const createSchema = z
  .object({
    artistId: z.uuid().optional(),
    artistProfileId: z.uuid().optional(),
    eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    address: z.string().trim().min(5).max(500),
    guests: z.string().trim().max(100).optional(),
    note: z.string().trim().max(2000).optional(),
    amountInr: z.number().int().min(0).max(10_000_000).optional(),
    artistAmountInr: z.number().int().min(0).max(10_000_000).optional(),
    platformFeeInr: z.number().int().min(0).max(10_000_000).optional(),
  })
  .refine((b) => Boolean(b.artistId || b.artistProfileId), {
    message: "artistId is required",
    path: ["artistId"],
  })
  .refine((b) => Boolean(b.eventDate || b.date), {
    message: "eventDate is required (YYYY-MM-DD)",
    path: ["eventDate"],
  });

const statusSchema = z.object({
  status: z.enum(["accepted", "rejected", "arrived", "finished"]),
});

const otpSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, "Enter the six-digit OTP"),
});

const venueVideoSchema = z.object({
  path: z.string().trim().min(1).max(500).optional(),
  venueVideoPath: z.string().trim().min(1).max(500).optional(),
}).refine((b) => Boolean(b.path || b.venueVideoPath), {
  message: "path is required",
  path: ["path"],
});

/**
 * @swagger
 * /booking-statuses:
 *   get:
 *     tags: [Bookings]
 *     summary: List all BookingStatus enum values (public)
 *     description: Returns pending, accepted, rejected, arrived, arrival_confirmed, performing, finished, completed for filters and UI tabs.
 *     responses:
 *       200:
 *         description: Booking status enum values
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     statuses:
 *                       type: array
 *                       items:
 *                         type: string
 *                         enum: [pending, accepted, rejected, arrived, arrival_confirmed, performing, finished, completed]
 *                       example: [pending, accepted, rejected, arrived, arrival_confirmed, performing, finished, completed]
 */
router.get("/booking-statuses", bookingController.listBookingStatuses);

/**
 * @swagger
 * /bookings:
 *   post:
 *     tags: [Bookings]
 *     summary: Customer creates a booking request (no payment)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [artistId, eventDate, address]
 *             properties:
 *               artistId: { type: string, format: uuid }
 *               eventDate: { type: string, format: date, example: "2026-11-24" }
 *               address: { type: string }
 *               guests: { type: string }
 *               note: { type: string }
 *               amountInr: { type: integer }
 *     responses:
 *       201:
 *         description: Booking created as pending
 */
router.post("/bookings", ...customerOnly, validate(createSchema), bookingController.createBooking);

/**
 * @swagger
 * /bookings:
 *   get:
 *     tags: [Bookings]
 *     summary: Customer — list my bookings (paginated)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *     responses:
 *       200:
 *         description: Customer booking list with pagination
 *       400:
 *         description: Invalid pagination query
 */
router.get("/bookings", ...customerOnly, bookingController.listMyBookings);

/**
 * @swagger
 * /bookings/{id}:
 *   get:
 *     tags: [Bookings]
 *     summary: Get one booking by id (customer or artist on the booking)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Booking detail
 *       404:
 *         description: Not found
 */
router.get("/bookings/:id", ...authed, validateParams(uuidParam), bookingController.getBookingById);

/**
 * @swagger
 * /bookings/{id}/codes:
 *   get:
 *     tags: [Bookings]
 *     summary: Patron — get arrival/closing OTP for the current booking stage
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Codes for the current stage (or none if not yet revealed)
 *       400:
 *         description: Codes not available yet / unpaid
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 */
router.get(
  "/bookings/:id/codes",
  ...customerOnly,
  validateParams(uuidParam),
  bookingController.getBookingCodes,
);

const reassignSchema = z.object({
  targetArtistProfileId: z.uuid(),
});

const verifyDiffSchema = z.object({
  razorpayOrderId: z.string().min(1).optional(),
  orderId: z.string().min(1).optional(),
  razorpayPaymentId: z.string().min(1).optional(),
  paymentId: z.string().min(1).optional(),
  razorpaySignature: z.string().min(1).optional(),
  signature: z.string().min(1).optional(),
});

/**
 * @swagger
 * /bookings/{id}/alternatives:
 *   get:
 *     tags: [Bookings]
 *     summary: Patron — suggested replacement artists after reject / date lock
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Alternative artists with price tags
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking not found
 */
router.get(
  "/bookings/:id/alternatives",
  ...customerOnly,
  validateParams(uuidParam),
  bookingController.getAlternatives,
);

/**
 * @swagger
 * /bookings/{id}/reassign:
 *   post:
 *     tags: [Bookings]
 *     summary: Patron — reassign booking to another artist
 *     description: Auto partial refund when the new quote is cheaper than amount already paid.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetArtistProfileId]
 *             properties:
 *               targetArtistProfileId: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Reassigned (or pending price difference)
 *       400:
 *         description: Invalid state / target
 *       403:
 *         description: Not the booking customer
 *       404:
 *         description: Booking or artist not found
 */
router.post(
  "/bookings/:id/reassign",
  ...customerOnly,
  validateParams(uuidParam),
  validate(reassignSchema),
  bookingController.reassignBooking,
);

/**
 * @swagger
 * /bookings/{id}/reassign/pay-difference:
 *   post:
 *     tags: [Bookings]
 *     summary: Patron — create Razorpay order for reassignment price difference
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetArtistProfileId]
 *             properties:
 *               targetArtistProfileId: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Razorpay order for the difference
 *       400:
 *         description: No difference due / invalid state
 *       403:
 *         description: Not the booking customer
 */
router.post(
  "/bookings/:id/reassign/pay-difference",
  ...customerOnly,
  validateParams(uuidParam),
  validate(reassignSchema),
  bookingController.payReassignDifference,
);

/**
 * @swagger
 * /bookings/{id}/reassign/verify-difference:
 *   post:
 *     tags: [Bookings]
 *     summary: Patron — verify supplementary Razorpay payment for reassignment
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               razorpayOrderId: { type: string }
 *               orderId: { type: string }
 *               razorpayPaymentId: { type: string }
 *               paymentId: { type: string }
 *               razorpaySignature: { type: string }
 *               signature: { type: string }
 *     responses:
 *       200:
 *         description: Difference verified; booking reassigned
 *       400:
 *         description: Invalid signature or payment
 *       403:
 *         description: Not the booking customer
 */
router.post(
  "/bookings/:id/reassign/verify-difference",
  ...customerOnly,
  validateParams(uuidParam),
  validate(verifyDiffSchema),
  bookingController.verifyReassignDifference,
);

/**
 * @swagger
 * /bookings/{id}/instant-refund:
 *   post:
 *     tags: [Bookings]
 *     summary: Patron — instant full Razorpay refund
 *     description: Used when artist rejects or date is locked by another booking.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Refund initiated
 *       400:
 *         description: Not refundable in current state
 *       403:
 *         description: Not the booking customer
 *       409:
 *         description: Refund already in progress or completed
 */
router.post(
  "/bookings/:id/instant-refund",
  ...customerOnly,
  validateParams(uuidParam),
  bookingController.instantRefund,
);

/**
 * @swagger
 * /artist/bookings:
 *   get:
 *     tags: [Bookings]
 *     summary: Artist — list paid bookings only (paginated, optional status filter)
 *     description: Unpaid / payment-pending bookings are hidden until paymentStatus is paid.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *       - in: query
 *         name: status
 *         required: false
 *         description: Filter by BookingStatus enum. Omit for all paid bookings.
 *         schema:
 *           type: string
 *           enum: [pending, accepted, rejected, arrived, arrival_confirmed, performing, finished, completed]
 *           example: pending
 *     responses:
 *       200:
 *         description: Artist booking list with pagination
 *       400:
 *         description: Invalid status or pagination query
 */
router.get("/artist/bookings", ...artistOnly, bookingController.listArtistBookings);

/**
 * @swagger
 * /artist/bookings/{id}/status:
 *   patch:
 *     tags: [Bookings]
 *     summary: Artist — update booking status
 *     description: |
 *       Allowed transitions include pending→accepted|rejected, accepted→arrived|rejected,
 *       performing→finished. Accepting a paid booking credits 25% advance to the artist wallet.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [accepted, rejected, arrived, finished]
 *     responses:
 *       200:
 *         description: Booking status updated
 *       400:
 *         description: Invalid transition
 *       403:
 *         description: Not the booking artist / unpaid
 *       409:
 *         description: Date already locked by another accepted booking
 */
router.patch(
  "/artist/bookings/:id/status",
  ...artistOnly,
  validateParams(uuidParam),
  validate(statusSchema),
  bookingController.updateBookingStatus,
);

/**
 * @swagger
 * /artist/bookings/{id}/arrival/verify:
 *   post:
 *     tags: [Bookings]
 *     summary: Artist — verify patron arrival OTP
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code: { type: string, example: "123456" }
 *     responses:
 *       200:
 *         description: Arrival confirmed
 *       400:
 *         description: Wrong stage or incorrect OTP
 *       429:
 *         description: Too many incorrect attempts
 */
router.post(
  "/artist/bookings/:id/arrival/verify",
  ...artistOnly,
  validateParams(uuidParam),
  validate(otpSchema),
  bookingController.verifyArrivalCode,
);

/**
 * @swagger
 * /artist/bookings/{id}/venue-video:
 *   post:
 *     tags: [Bookings]
 *     summary: Artist — submit venue video after arrival
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               path:
 *                 type: string
 *                 description: S3 object key from direct upload
 *               venueVideoPath:
 *                 type: string
 *                 description: Alias for path
 *     responses:
 *       200:
 *         description: Venue video saved; booking moves to performing
 *       400:
 *         description: Invalid key or wrong stage
 */
router.post(
  "/artist/bookings/:id/venue-video",
  ...artistOnly,
  validateParams(uuidParam),
  validate(venueVideoSchema),
  bookingController.submitVenueVideo,
);

/**
 * @swagger
 * /artist/bookings/{id}/closing/verify:
 *   post:
 *     tags: [Bookings]
 *     summary: Artist — verify patron closing OTP and complete the show
 *     description: On success, booking becomes completed and remaining 75% credits to the artist wallet.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code: { type: string, example: "654321" }
 *     responses:
 *       200:
 *         description: Show completed; remaining wallet credit applied
 *       400:
 *         description: Wrong stage or incorrect OTP
 *       429:
 *         description: Too many incorrect attempts
 */
router.post(
  "/artist/bookings/:id/closing/verify",
  ...artistOnly,
  validateParams(uuidParam),
  validate(otpSchema),
  bookingController.verifyClosingCode,
);

export default router;
