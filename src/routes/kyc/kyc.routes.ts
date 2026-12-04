import { Router } from "express";
import { z } from "zod";
import * as kycController from "../../controllers/kyc.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();

const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;

const completeSchema = z.object({
  clientId: z.string().trim().min(1),
});

/**
 * @swagger
 * /artist/kyc/digilocker/initiate:
 *   post:
 *     tags: [KYC]
 *     summary: Start Surepass Digilocker Via Link KYC for the logged-in artist
 *     description: |
 *       **Artist only** — bearer JWT with `role: ARTIST`. No request body.
 *       Calls Surepass `POST /api/v1/digilocker/initialize`, stores `kycClientId` on the profile, sets `kycStatus` to `pending`.
 *       Open `data.session.url` in a browser/WebView or pass `data.session.token` to the Digiboost SDK.
 *       Configure a publicly reachable `PUBLIC_API_URL` / `SUREPASS_WEBHOOK_URL` so Surepass can hit `POST /webhooks/surepass`.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Digilocker session created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     message: { type: string }
 *                     session:
 *                       type: object
 *                       properties:
 *                         clientId: { type: string }
 *                         token: { type: string, nullable: true }
 *                         url: { type: string, format: uri, nullable: true }
 *                         expirySeconds: { type: integer, nullable: true }
 *                     profile: { $ref: '#/components/schemas/ArtistProfile' }
 *             example:
 *               success: true
 *               data:
 *                 message: Digilocker KYC session created. Open the URL or pass token to Digiboost SDK.
 *                 session:
 *                   clientId: digilocker_7f3a9c2e1b4d
 *                   token: sp_dl_token_example
 *                   url: https://digilocker.surepass.app/session/7f3a9c2e1b4d
 *                   expirySeconds: 900
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   kycStatus: pending
 *                   kycClientId: digilocker_7f3a9c2e1b4d
 *                   rateInr: 25000
 *                   pricingUnit: event
 *       400:
 *         description: KYC already completed
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: KYC is already completed
 *       401:
 *         description: Missing or invalid bearer token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Missing bearer token
 *       403:
 *         description: Caller is not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: You do not have access to this resource
 *       503:
 *         description: Surepass not configured
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Surepass is not configured (missing SUREPASS_API_TOKEN)
 */
router.post(
  "/artist/kyc/digilocker/initiate",
  ...artistOnly,
  kycController.initiateDigilocker,
);

/**
 * @swagger
 * /artist/kyc/status:
 *   get:
 *     tags: [KYC]
 *     summary: Get Digilocker KYC status for the logged-in artist
 *     description: |
 *       **Artist only** — returns stored Digilocker KYC fields for the logged-in artist (no Surepass round-trip).
 *       `kycStatus` is one of `not_started`, `pending`, `success`, or `failed`.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: KYC status
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     kyc:
 *                       type: object
 *                       properties:
 *                         kycStatus: { type: string, enum: [not_started, pending, success, failed] }
 *                         kycClientId: { type: string, nullable: true }
 *                         kycVerifiedName: { type: string, nullable: true }
 *                         kycMaskedAadhaar: { type: string, nullable: true }
 *                         kycDob: { type: string, nullable: true }
 *                         kycGender: { type: string, nullable: true }
 *                         kycVerifiedAt: { type: string, format: date-time, nullable: true }
 *             example:
 *               success: true
 *               data:
 *                 kyc:
 *                   kycStatus: success
 *                   kycClientId: digilocker_7f3a9c2e1b4d
 *                   kycVerifiedName: Arjun Mehta
 *                   kycMaskedAadhaar: XXXX-XXXX-4321
 *                   kycDob: "1995-08-12"
 *                   kycGender: M
 *                   kycVerifiedAt: "2026-02-08T14:22:00.000Z"
 *       401:
 *         description: Missing or invalid bearer token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Missing bearer token
 *       403:
 *         description: Caller is not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: You do not have access to this resource
 *       404:
 *         description: Artist profile not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Artist profile not found
 */
router.get("/artist/kyc/status", ...artistOnly, kycController.getStatus);

/**
 * @swagger
 * /artist/kyc/digilocker/complete:
 *   post:
 *     tags: [KYC]
 *     summary: Finalize Digilocker KYC after client success (downloads Aadhaar from Surepass)
 *     description: |
 *       **Artist only** — call after Digilocker UI reports success (or after redirect) with the same `clientId` from initiate.
 *       Downloads Aadhaar from Surepass, sets `kycStatus` to `success`, and returns the updated flat artist profile.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [clientId]
 *             properties:
 *               clientId:
 *                 type: string
 *                 description: client_id from Digilocker success / initiate
 *                 example: digilocker_7f3a9c2e1b4d
 *           example:
 *             clientId: digilocker_7f3a9c2e1b4d
 *     responses:
 *       200:
 *         description: KYC completed and Aadhaar details stored
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     message: { type: string }
 *                     profile: { $ref: '#/components/schemas/ArtistProfile' }
 *             example:
 *               success: true
 *               data:
 *                 message: KYC completed.
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   kycStatus: success
 *                   kycClientId: digilocker_7f3a9c2e1b4d
 *                   kycVerifiedName: Arjun Mehta
 *                   kycMaskedAadhaar: XXXX-XXXX-4321
 *                   rateInr: 25000
 *                   pricingUnit: event
 *       400:
 *         description: Missing clientId or invalid session
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: clientId is required
 *       401:
 *         description: Missing or invalid bearer token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Missing bearer token
 *       403:
 *         description: Caller is not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: You do not have access to this resource
 *       404:
 *         description: No KYC session for this client_id
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: No artist KYC session found for this client_id
 */
router.post(
  "/artist/kyc/digilocker/complete",
  ...artistOnly,
  validate(completeSchema),
  kycController.completeDigilocker,
);

/**
 * @swagger
 * /artist/kyc/digilocker/callback:
 *   get:
 *     tags: [KYC]
 *     summary: Mobile deep-link bounce after Surepass Digilocker completion
 *     responses:
 *       200:
 *         description: HTML bridge redirecting to kalzo://kyc/digilocker/return
 */
router.get("/artist/kyc/digilocker/callback", kycController.digilockerMobileCallback);

/**
 * @swagger
 * /webhooks/surepass:
 *   post:
 *     tags: [KYC]
 *     summary: Surepass Digilocker webhook (public)
 *     description: |
 *       **Public** — Surepass server-to-server callback (no JWT). Not for mobile app clients.
 *       On `status: success`, completes KYC for the artist matched by `client_id` (same flow as `POST /artist/kyc/digilocker/complete`).
 *       Point `SUREPASS_WEBHOOK_URL` at this path under your public API base.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [client_id]
 *             properties:
 *               client_id: { type: string, example: digilocker_7f3a9c2e1b4d }
 *               status: { type: string, example: success }
 *               type: { type: string, example: digilocker }
 *           example:
 *             client_id: digilocker_7f3a9c2e1b4d
 *             status: success
 *             type: digilocker
 *     responses:
 *       200:
 *         description: Webhook processed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     message: { type: string }
 *                     profile:
 *                       nullable: true
 *                       allOf:
 *                         - { $ref: '#/components/schemas/ArtistProfile' }
 *             example:
 *               success: true
 *               data:
 *                 message: Webhook processed.
 *                 profile:
 *                   id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   kycStatus: success
 *                   kycClientId: digilocker_7f3a9c2e1b4d
 *       400:
 *         description: Invalid webhook payload
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Invalid webhook payload
 */
router.post("/webhooks/surepass", kycController.surepassWebhook);

export default router;
