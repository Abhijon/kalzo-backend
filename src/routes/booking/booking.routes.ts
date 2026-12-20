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
    eventTime: z.string().trim().min(1).max(32).optional(),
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
 *               artistId:
 *                 type: string
 *                 format: uuid
 *                 description: ArtistProfile.id (alias artistProfileId)
 *               artistProfileId: { type: string, format: uuid }
 *               eventDate: { type: string, format: date, example: "2026-11-24" }
 *               date: { type: string, format: date, description: Alias for eventDate }
 *               eventTime: { type: string, example: "07:00 PM" }
 *               address: { type: string }
 *               guests: { type: string }
 *               note: { type: string }
 *               amountInr: { type: integer, description: Artist quote in INR; server may recalculate from profile }
 *           example:
 *             artistId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *             eventDate: "2026-11-24"
 *             address: 12 Marine Drive, Mumbai 400020
 *             guests: "150"
 *             note: Sangeet evening — need setup by 6pm
 *     responses:
 *       201:
 *         description: Booking created as pending (payment required next)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 booking:
 *                   id: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   customerUserId: e4f5a6b7-c8d9-0123-efab-234567890123
 *                   eventDate: "2026-11-24"
 *                   status: pending
 *                   paymentStatus: unpaid
 *                   amountInr: 25000
 *                   platformFeeInr: 500
 *                   customerPaysInr: 25500
 *       400:
 *         description: Invalid body or artist unavailable on date
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not a customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Artist not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 bookings:
 *                   - id: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                     eventDate: "2026-11-24"
 *                     status: accepted
 *                     paymentStatus: paid
 *                     amountInr: 25000
 *                     customerPaysInr: 25500
 *                     artist:
 *                       id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                       stageName: DJ Nova
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 3
 *                   totalPages: 1
 *                   hasNextPage: false
 *                   hasPrevPage: false
 *       400:
 *         description: Invalid pagination query
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid, example: a1b2c3d4-e5f6-4789-a012-3456789abcde }
 *     responses:
 *       200:
 *         description: Booking detail (patron sees OTP codes when codeReveal allows)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data:
 *                   type: object
 *                   properties:
 *                     booking: { $ref: '#/components/schemas/Booking' }
 *       403:
 *         description: Not a participant on this booking
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Codes for the current stage (or none if not yet revealed)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 booking:
 *                   id: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   status: arrived
 *                   codeReveal: arrival
 *                   arrivalCode: "482910"
 *                   closingCode: null
 *       400:
 *         description: Codes not available yet / unpaid
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not the booking customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Booking not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Alternative verified artists with price tags for reassignment
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 alternatives:
 *                   - id: d4e5f6a7-b8c9-0123-def0-234567890123
 *                     stageName: tabla Raja
 *                     rateInr: 22000
 *                     priceTag: same
 *       403:
 *         description: Not the booking customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Booking not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetArtistProfileId]
 *             properties:
 *               targetArtistProfileId:
 *                 type: string
 *                 format: uuid
 *                 description: ArtistProfile.id of replacement artist from GET /bookings/{id}/alternatives
 *           example:
 *             targetArtistProfileId: d4e5f6a7-b8c9-0123-def0-234567890123
 *     responses:
 *       200:
 *         description: Reassigned (or pending price difference)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Booking reassigned.
 *                 needsSupplementaryPayment: false
 *                 booking:
 *                   id: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   artistProfileId: d4e5f6a7-b8c9-0123-def0-234567890123
 *                   status: pending
 *       400:
 *         description: Invalid state / target
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not the booking customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Booking or artist not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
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
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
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
 *           example:
 *             razorpayOrderId: order_NxDiff789
 *             razorpayPaymentId: pay_NxDiff789
 *             razorpaySignature: a8f3c2d1e9b7f6543210abcdef09876543210abcd
 *     responses:
 *       200:
 *         description: Difference verified; booking reassigned
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 success: true
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   artistProfileId: "d4e5f6a7-b8c9-4012-d345-678901bcdef0"
 *                   amountInr: 28000
 *                   totalPaidInr: 28000
 *                   supplementaryAmountInr: 2500
 *                   status: pending
 *                   paymentStatus: paid
 *                   reassignmentCount: 1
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
 *     description: |
 *       Used when artist rejects or date is locked by another booking.
 *       Refunds totalPaidInr (artist amount + platform fee). Booking moves to cancelled.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     responses:
 *       200:
 *         description: Refund initiated
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 success: true
 *                 refundId: rfnd_NxFullRefund456
 *                 amountInr: 25500
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   status: cancelled
 *                   paymentStatus: paid
 *                   amountInr: 0
 *                   totalPaidInr: 0
 *                   refundStatus: refunded
 *                   refundAmountInr: 25500
 *                   refundRazorpayId: rfnd_NxFullRefund456
 *                   refundProcessedAt: "2026-11-18T14:22:00.000Z"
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

router.post(
  "/bookings/:id/cancel",
  ...customerOnly,
  validateParams(uuidParam),
  bookingController.cancelBooking,
);

/**
 * @swagger
 * /artist/bookings:
 *   get:
 *     tags: [Bookings]
 *     summary: Artist — list paid bookings only (paginated, optional status filter)
 *     description: |
 *       Unpaid / payment-pending bookings are hidden until paymentStatus is paid.
 *       amountInr on each row is artist earnings; platformFeeInr is not credited to the wallet.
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
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 status: pending
 *                 bookings:
 *                   - id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                     eventDate: "2026-11-24"
 *                     amountInr: 25000
 *                     platformFeeInr: 500
 *                     customerPaysInr: 25500
 *                     status: pending
 *                     paymentStatus: paid
 *                     customer:
 *                       fullName: Navneet Sharma
 *                       location: Mumbai
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 1
 *                   totalPages: 1
 *                   hasNextPage: false
 *                   hasPrevPage: false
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
 *       performing→finished. On **accept**, 25% of **amountInr** (artist earnings, not platform fee)
 *       is credited to the artist Kalzo wallet as advance (e.g. ₹6,250 on amountInr 25000).
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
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
 *           examples:
 *             accept:
 *               summary: Accept invitation (wallet advance)
 *               value:
 *                 status: accepted
 *             reject:
 *               value:
 *                 status: rejected
 *     responses:
 *       200:
 *         description: Booking status updated
 *         content:
 *           application/json:
 *             examples:
 *               accepted:
 *                 summary: Date locked; 25% wallet advance on amountInr
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Booking accepted. This date is now locked for you."
 *                     displacedCount: 0
 *                     booking:
 *                       id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                       status: accepted
 *                       amountInr: 25000
 *                       platformFeeInr: 500
 *                       customerPaysInr: 25500
 *                       paymentStatus: paid
 *               arrived:
 *                 value:
 *                   success: true
 *                   data:
 *                     message: "Booking arrived."
 *                     booking:
 *                       id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                       status: arrived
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
 *     description: Patron shares the six-digit code from GET /bookings/{id}/codes when status is arrived.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code: { type: string, pattern: "^\\d{6}$", example: "482910" }
 *           example:
 *             code: "482910"
 *     responses:
 *       200:
 *         description: Arrival confirmed — next step is venue video
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Arrival confirmed. Record your venue check-in video next."
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   status: arrival_confirmed
 *                   amountInr: 25000
 *                   paymentStatus: paid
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
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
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
 *           example:
 *             path: "media/user-b2c3/venue-clips/2026-11-24-checkin.webm"
 *     responses:
 *       200:
 *         description: Venue video saved; booking moves to performing
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Venue video saved. Enjoy the performance — ask for the closing OTP when done."
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   status: performing
 *                   hasVenueVideo: true
 *                   venueVideoUrl: "https://cdn.kalzo.in/media/user-b2c3/venue-clips/2026-11-24-checkin.webm"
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
 *     description: |
 *       On success, booking becomes **completed**. Remaining **75% of amountInr** (artist earnings)
 *       credits to the artist Kalzo wallet — e.g. ₹18,750 when amountInr is 25000 after ₹6,250 advance on accept.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [code]
 *             properties:
 *               code: { type: string, pattern: "^\\d{6}$", example: "119384" }
 *           example:
 *             code: "119384"
 *     responses:
 *       200:
 *         description: Show completed; remaining wallet credit applied
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Show completed. Remaining 75% credited to your Kalzo wallet."
 *                 booking:
 *                   id: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   status: completed
 *                   amountInr: 25000
 *                   payoutStatus: setup_required
 *                   paymentStatus: paid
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
