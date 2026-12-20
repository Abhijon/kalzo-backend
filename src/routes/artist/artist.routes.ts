import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as artistController from "../../controllers/artist.controller";
import { authenticate, authorize, optionalAuthenticate } from "../../middleware/common.middleware";
import { uploadArtistProfile } from "../../middleware/multer.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();

const artistSignupSchema = z.object({
  email: z.email(),
  mobileNumber: z.string().regex(/^\d{10}$/, "Mobile number must be 10 digits"),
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

const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;

/**
 * @swagger
 * /artist-signup:
 *   post:
 *     tags: [Artist]
 *     summary: Create an artist account with email and mobile only (no password; verify OTP next)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/ArtistSignupRequest' }
 *     responses:
 *       201:
 *         description: Artist account created; call /verify-otp with the static OTP
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/ArtistSignupResponse' }
 *             example:
 *               success: true
 *               data:
 *                 message: Account created. Verify the OTP to activate it.
 *                 user:
 *                   id: d4e5f6a7-b8c9-0123-def0-234567890123
 *                   email: nova@example.com
 *                   role: ARTIST
 *                   isActive: false
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   mobileNumber: "9123456780"
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       200:
 *         description: |
 *           Resumed — this email started an ARTIST signup but never verified the OTP.
 *           Mobile number is refreshed and `resumed: true` is returned; go to the OTP screen.
 *           `cooldownSeconds` is the time left before resend is allowed.
 *       409:
 *         description: |
 *           `code` tells the frontend what happened:
 *           - `EMAIL_ALREADY_REGISTERED` — verified artist account; send the user to login
 *           - `EMAIL_REGISTERED_OTHER_ROLE` — verified customer account with this email
 *           - `SIGNUP_PENDING_OTHER_ROLE` — unverified customer signup with this email
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/artist-signup", validate(artistSignupSchema), artistController.signup);

/**
 * @swagger
 * /artist/profile:
 *   get:
 *     tags: [Artist]
 *     summary: Get the logged-in artist's onboarding profile
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Artist profile (flat shape with media URLs)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   userId: d4e5f6a7-b8c9-0123-def0-234567890123
 *                   stageName: DJ Nova
 *                   verificationStatus: unverified
 *                   kycStatus: success
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Profile not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/artist/profile", ...artistOnly, artistController.getProfile);

/**
 * @swagger
 * /artist/profile:
 *   post:
 *     tags: [Artist]
 *     summary: Submit artist profile for verification
 *     description: |
 *       Requires Digilocker KYC (`kycStatus=success`) first.
 *       Preferred: upload media via POST /media/uploads (presigned S3), then
 *       send application/json with photoPath, artPhotoPath, faceVideoPath, reels[].
 *       Legacy: multipart/form-data with binary files still works.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - stageName
 *               - legalName
 *               - baseCity
 *               - stateName
 *               - currentCity
 *               - currentState
 *               - preferredCities
 *               - discipline
 *               - subcategory
 *               - bio
 *               - instagram
 *               - rateInr
 *               - bankAccountHolder
 *               - bankName
 *               - bankAccountNumber
 *               - bankIfsc
 *               - photoPath
 *               - artPhotoPath
 *               - faceVideoPath
 *               - reels
 *             properties:
 *               stageName: { type: string }
 *               legalName: { type: string }
 *               baseCity: { type: string }
 *               stateName: { type: string }
 *               currentCity: { type: string }
 *               currentState: { type: string }
 *               preferredCities:
 *                 type: array
 *                 items: { type: string }
 *               preferredStates:
 *                 type: array
 *                 items: { type: string }
 *               discipline: { type: string }
 *               subcategory: { type: string }
 *               bio: { type: string }
 *               instagram: { type: string }
 *               rateInr: { type: integer }
 *               pricingUnit: { type: string, enum: [hour, event, plate] }
 *               travelSetting: { type: string, enum: [including, excluding, none] }
 *               travelChargeInr: { type: integer }
 *               stayChargeInr: { type: integer }
 *               cityRates: { type: object }
 *               primaryReel: { type: integer }
 *               bankAccountHolder: { type: string }
 *               bankName: { type: string }
 *               bankAccountNumber: { type: string }
 *               bankIfsc: { type: string }
 *               photoPath: { type: string, description: S3 key from /media/uploads }
 *               artPhotoPath: { type: string }
 *               faceVideoPath: { type: string }
 *               reels:
 *                 type: array
 *                 items: { type: string }
 *                 minItems: 2
 *                 maxItems: 4
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             description: Legacy file upload path
 *             properties:
 *               photo: { type: string, format: binary }
 *               artPhoto: { type: string, format: binary }
 *               faceVideo: { type: string, format: binary }
 *               reels: { type: array, items: { type: string, format: binary } }
 *     responses:
 *       200:
 *         description: Profile saved and submitted for verification
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Profile submitted for verification.
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   verificationStatus: unverified
 *                   stageName: DJ Nova
 *                   photoUrl: https://cdn.example.com/.../photo.jpg
 *       400:
 *         description: Invalid fields or missing media
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist or KYC incomplete
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/artist/profile", ...artistOnly, uploadArtistProfile, artistController.saveProfile);

/**
 * @swagger
 * /artist/profile:
 *   patch:
 *     tags: [Artist]
 *     summary: Update an existing artist profile
 *     description: |
 *       Partial update for bio, pricing, locations, travel settings, and media.
 *       All fields are optional. Media keys must be presigned S3 keys from /media/uploads.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               stageName: { type: string }
 *               legalName: { type: string }
 *               baseCity: { type: string }
 *               stateName: { type: string }
 *               currentCity: { type: string }
 *               currentState: { type: string }
 *               preferredCities:
 *                 type: array
 *                 items: { type: string }
 *               preferredStates:
 *                 type: array
 *                 items: { type: string }
 *               discipline: { type: string }
 *               subcategory: { type: string }
 *               bio: { type: string }
 *               instagram: { type: string }
 *               rateInr: { type: integer }
 *               pricingUnit: { type: string, enum: [hour, event, plate] }
 *               travelSetting: { type: string, enum: [including, excluding, none] }
 *               travelChargeInr: { type: integer }
 *               stayChargeInr: { type: integer }
 *               cityRates: { type: object }
 *               primaryReel: { type: integer }
 *               bankAccountHolder: { type: string }
 *               bankName: { type: string }
 *               bankAccountNumber: { type: string }
 *               bankIfsc: { type: string }
 *               photoPath: { type: string, description: S3 key }
 *               artPhotoPath: { type: string, description: S3 key }
 *               faceVideoPath: { type: string, description: S3 key }
 *               reels:
 *                 type: array
 *                 items: { type: string }
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Profile updated.
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   rateInr: 18000
 *                   bio: Updated bio text.
 *       400:
 *         description: Invalid fields or media keys
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Profile not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.patch("/artist/profile", ...artistOnly, artistController.updateProfile);

/**
 * @swagger
 * /artists/verified:
 *   get:
 *     tags: [Artist]
 *     summary: List verified artists (paginated, flat response for customers)
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 10 }
 *       - in: query
 *         name: discipline
 *         schema: { type: string, example: Musicians }
 *         description: Art form type
 *       - in: query
 *         name: subcategory
 *         schema: { type: string, example: Guitarist }
 *       - in: query
 *         name: city
 *         schema: { type: string, example: Mumbai }
 *         description: City to match (see tier). Prefer city over state when both are sent.
 *       - in: query
 *         name: state
 *         schema: { type: string, example: Rajasthan }
 *         description: State to match when city is omitted (see tier)
 *       - in: query
 *         name: tier
 *         schema:
 *           type: string
 *           enum: [all, current, base, preferred]
 *           default: all
 *         description: |
 *           Narrow city/state match.
 *           all = current + base + preferred;
 *           current = currentCity / currentState;
 *           base = baseCity / stateName;
 *           preferred = preferredCities / preferredStates.
 *           Aliases: visiting→current, pref→preferred.
 *       - in: query
 *         name: maxRate
 *         schema: { type: integer, example: 25000 }
 *         description: Maximum rateInr
 *       - in: query
 *         name: anyDay
 *         schema: { type: boolean, example: true }
 *         description: If true, artists with at least one active weekday (ignores date/weekday)
 *       - in: query
 *         name: date
 *         schema: { type: string, format: date, example: "2026-11-24" }
 *         description: Only artists whose recurring weekday for this date is active
 *       - in: query
 *         name: weekday
 *         schema: { type: integer, minimum: 0, maximum: 6, example: 1 }
 *         description: 0=Sunday … 6=Saturday (or use day=monday)
 *       - in: query
 *         name: day
 *         schema: { type: string, example: monday }
 *     responses:
 *       200:
 *         description: Verified artists only
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 artists:
 *                   - id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     stageName: DJ Nova
 *                     discipline: Music
 *                     rateInr: 15000
 *                     avgRating: 4.8
 *                     reviewCount: 12
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 24
 *                   totalPages: 3
 *                   hasNextPage: true
 *                   hasPrevPage: false
 *       400:
 *         description: Invalid date/weekday/tier filter
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/artists/verified", optionalAuthenticate, artistController.listVerifiedArtists);

/**
 * @swagger
 * /artists/{id}:
 *   get:
 *     tags: [Artist]
 *     summary: Get one verified artist by id (public, no auth)
 *     description: Returns public artist details with media URLs, including live face video. Bank and KYC PII are omitted.
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: ArtistProfile.id — same id as in GET /artists/verified
 *         schema: { type: string, format: uuid, example: c3d4e5f6-a7b8-9012-cdef-123456789012 }
 *     responses:
 *       200:
 *         description: Artist detail (public verified profile + faceVideoUrl)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 artist:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   stageName: DJ Nova
 *                   bio: Wedding and corporate events across Maharashtra.
 *                   rateInr: 15000
 *                   faceVideoUrl: https://cdn.example.com/.../face.mp4
 *                   avgRating: 4.8
 *       400:
 *         description: Invalid artist id
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Artist not found or not verified
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/artists/:id", optionalAuthenticate, validateParams(artistIdParam), artistController.getArtistById);

export default router;
