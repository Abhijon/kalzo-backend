import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as adminController from "../../controllers/admin.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();

// Temporary: allow ARTIST too so you can test; remove ARTIST later and keep ADMIN only.
const adminOrArtist = [authenticate, authorize(ROLES.ADMIN, ROLES.ARTIST)] as const;

const rejectSchema = z.object({
  reason: z.string().trim().min(1, "A rejection comment is required").max(2000),
});

const artistIdParam = z.object({
  id: z.uuid("Artist id must be a valid UUID"),
});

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
 * /admin/artists:
 *   get:
 *     tags: [Admin]
 *     summary: List all artist profiles (paginated)
 *     description: Flat artist rows including verification and KYC status. Includes bank fields for admin review.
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
 *         description: Flat artist list with pagination
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 artists:
 *                   - id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     userId: d4e5f6a7-b8c9-0123-def0-234567890123
 *                     stageName: DJ Nova
 *                     verificationStatus: unverified
 *                     kycStatus: success
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 45
 *                   totalPages: 5
 *                   hasNextPage: true
 *                   hasPrevPage: false
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/admin/artists", ...adminOrArtist, adminController.listArtists);

/**
 * @swagger
 * /admin/artists/{id}:
 *   get:
 *     tags: [Admin]
 *     summary: Get one artist profile with media paths and verification status
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid, example: c3d4e5f6-a7b8-9012-cdef-123456789012 }
 *     responses:
 *       200:
 *         description: Artist detail (flat profile incl. bank & KYC fields)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 artist:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   userId: d4e5f6a7-b8c9-0123-def0-234567890123
 *                   stageName: DJ Nova
 *                   verificationStatus: unverified
 *                   photoUrl: https://cdn.example.com/artist-profile-images/.../photo.jpg
 *       404:
 *         description: Not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/admin/artists/:id", ...adminOrArtist, validateParams(artistIdParam), adminController.getArtist);

/**
 * @swagger
 * /admin/artists/{id}/verify:
 *   patch:
 *     tags: [Admin]
 *     summary: Mark artist as verified (visible to customers)
 *     description: Requires Digilocker KYC (`kycStatus=success`) before admin can verify.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: verificationStatus set to verified
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Artist verified.
 *                 artist:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   verificationStatus: verified
 *       400:
 *         description: Already verified, or Digilocker KYC not completed
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.patch("/admin/artists/:id/verify", ...adminOrArtist, validateParams(artistIdParam), adminController.verifyArtist);

/**
 * @swagger
 * /admin/artists/{id}/reject:
 *   patch:
 *     tags: [Admin]
 *     summary: Reject artist (comment required)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/RejectArtistRequest' }
 *           example:
 *             reason: Profile photo does not meet quality guidelines. Please re-upload a clearer headshot.
 *     responses:
 *       200:
 *         description: verificationStatus set to rejected
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Artist rejected.
 *                 artist:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   verificationStatus: rejected
 *                   rejectionReason: Profile photo does not meet quality guidelines.
 *       400:
 *         description: Missing rejection comment
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.patch(
  "/admin/artists/:id/reject",
  ...adminOrArtist,
  validateParams(artistIdParam),
  validate(rejectSchema),
  adminController.rejectArtist,
);

/**
 * @swagger
 * /admin/bookings:
 *   get:
 *     tags: [Admin]
 *     summary: List all bookings (paginated)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: page, schema: { type: integer, default: 1 } }
 *       - { in: query, name: limit, schema: { type: integer, default: 10, maximum: 100 } }
 *     responses:
 *       200: { description: Bookings with pagination meta }
 */
router.get("/admin/bookings", ...adminOrArtist, adminController.listBookings);

const bookingIdParam = z.object({
  id: z.uuid("Booking id must be a valid UUID"),
});

/**
 * @swagger
 * /admin/bookings/{id}/release-payout:
 *   post:
 *     tags: [Admin]
 *     summary: Mark booking payout as released (manual settlement tracking)
 *     description: |
 *       Sets payoutStatus to released after show completion.
 *       Does not transfer money itself — use Wallet withdraw flow for artist bank payouts.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Booking.id UUID
 *         schema: { type: string, format: uuid, example: a1b2c3d4-e5f6-4789-a012-3456789abcde }
 *     responses:
 *       200:
 *         description: Payout marked released (idempotent if already released)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Payout marked released.
 *                 booking:
 *                   id: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   status: completed
 *                   payoutStatus: released
 *       400:
 *         description: Booking not completed
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Booking not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/admin/bookings/:id/release-payout",
  ...adminOrArtist,
  validateParams(bookingIdParam),
  adminController.releaseBookingPayout,
);

export default router;