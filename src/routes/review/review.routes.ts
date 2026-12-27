import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as reviewController from "../../controllers/review.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";

const router = Router();
const customerOnly = [authenticate, authorize(ROLES.CUSTOMER)] as const;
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

/**
 * @swagger
 * /bookings/{id}/review:
 *   post:
 *     tags: [Reviews]
 *     summary: Customer creates a review after booking is completed
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Booking.id UUID (must be completed)
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [rating, body]
 *             properties:
 *               rating: { type: integer, minimum: 1, maximum: 5 }
 *               body: { type: string, minLength: 1, maxLength: 2000 }
 *               tags:
 *                 type: array
 *                 maxItems: 12
 *                 items: { type: string, maxLength: 40 }
 *           example:
 *             rating: 5
 *             body: "Electric energy from the first song. Crowd was on their feet all evening."
 *             tags: [Punctual, Great vibe, Professional]
 *     responses:
 *       201:
 *         description: Review created
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: "Review saved. Thank you."
 *                 review:
 *                   id: "e5f6a7b8-c9d0-4123-e456-789012cdef01"
 *                   bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                   artistProfileId: "b2c3d4e5-f6a7-4890-b123-456789abcdef"
 *                   rating: 5
 *                   body: "Electric energy from the first song. Crowd was on their feet all evening."
 *                   tags: [Punctual, Great vibe, Professional]
 *                   stars: "★★★★★"
 *                   who: "NAVNEET S."
 *                   when: "NOV 2026"
 *                 avgRating: 4.8
 *                 reviewCount: 12
 *       400:
 *         description: Booking not completed / invalid body
 *       409:
 *         description: Already reviewed
 */
router.post(
  "/bookings/:id/review",
  ...customerOnly,
  validateParams(uuidParam),
  reviewController.createReview,
);

/**
 * @swagger
 * /bookings/{id}/review:
 *   patch:
 *     tags: [Reviews]
 *     summary: Customer edits a review within 15 days of posting
 *     security: [{ bearerAuth: [] }]
 */
router.patch(
  "/bookings/:id/review",
  ...customerOnly,
  validateParams(uuidParam),
  reviewController.updateReview,
);

/**
 * @swagger
 * /bookings/{id}/review:
 *   get:
 *     tags: [Reviews]
 *     summary: Get review for a booking (customer or artist)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid, example: "a1b2c3d4-e5f6-4789-a012-3456789abcde" }
 *     responses:
 *       200:
 *         description: Review payload (review may be null)
 *         content:
 *           application/json:
 *             examples:
 *               withReview:
 *                 value:
 *                   success: true
 *                   data:
 *                     hasReview: true
 *                     review:
 *                       id: "e5f6a7b8-c9d0-4123-e456-789012cdef01"
 *                       bookingId: "a1b2c3d4-e5f6-4789-a012-3456789abcde"
 *                       rating: 5
 *                       body: "Electric energy from the first song."
 *                       tags: [Punctual, Great vibe]
 *                       createdAt: "2026-11-25T09:00:00.000Z"
 *               noReview:
 *                 value:
 *                   success: true
 *                   data:
 *                     hasReview: false
 *                     review: null
 */
router.get(
  "/bookings/:id/review",
  ...authed,
  validateParams(uuidParam),
  reviewController.getBookingReview,
);

/**
 * @swagger
 * /artists/{id}/reviews:
 *   get:
 *     tags: [Reviews]
 *     summary: Public paginated reviews for an artist
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid, example: "b2c3d4e5-f6a7-4890-b123-456789abcdef" }
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *     responses:
 *       200:
 *         description: Reviews + avgRating + breakdown
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 avgRating: 4.8
 *                 reviewCount: 12
 *                 breakdown:
 *                   "5": 9
 *                   "4": 2
 *                   "3": 1
 *                   "2": 0
 *                   "1": 0
 *                 reviews:
 *                   - id: "e5f6a7b8-c9d0-4123-e456-789012cdef01"
 *                     rating: 5
 *                     body: "Electric energy from the first song."
 *                     tags: [Punctual, Great vibe]
 *                     who: "NAVNEET S."
 *                     stars: "★★★★★"
 *                     when: "NOV 2026"
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 12
 *                   totalPages: 2
 *                   hasNextPage: true
 *                   hasPrevPage: false
 *       404:
 *         description: Artist not found
 */
router.get(
  "/artists/:id/reviews",
  validateParams(uuidParam),
  reviewController.listArtistReviews,
);

export default router;