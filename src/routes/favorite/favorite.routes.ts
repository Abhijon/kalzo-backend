import { Router } from "express";
import { z } from "zod";
import * as favoriteController from "../../controllers/favorite.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();
const customerOnly = [authenticate, authorize(ROLES.CUSTOMER)] as const;

const addFavoriteBodySchema = z.object({
  artistId: z.string().trim().min(1, "artistId is required"),
});

/**
 * @swagger
 * /favorites:
 *   get:
 *     tags: [Favorites]
 *     summary: List all favorited artists for the logged-in patron
 *     description: Each item includes `favoriteId`, `favoritedAt`, and a flat `artist` object (same shape as verified artist cards).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of favorite items with full flat artist details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     favorites:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           favoriteId: { type: string, format: uuid }
 *                           favoritedAt: { type: string, format: date-time }
 *                           artist: { $ref: '#/components/schemas/ArtistProfile' }
 *             example:
 *               success: true
 *               data:
 *                 favorites:
 *                   - favoriteId: "fav-uuid-1"
 *                     favoritedAt: "2026-02-20T09:00:00.000Z"
 *                     artist:
 *                       id: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *                       stageName: "DJ Nova"
 *                       verificationStatus: verified
 *                       rateInr: 15000
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Forbidden (customer only)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/favorites", ...customerOnly, favoriteController.listFavorites);

/**
 * @swagger
 * /favorites/ids:
 *   get:
 *     tags: [Favorites]
 *     summary: Get an array of favorited artist IDs for the logged-in patron
 *     description: Lightweight list for heart-toggle UI state without full artist payloads.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of artist profile IDs
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     favoriteArtistIds:
 *                       type: array
 *                       items: { type: string, format: uuid }
 *             example:
 *               success: true
 *               data:
 *                 favoriteArtistIds:
 *                   - "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *                   - "d4e5f6a7-b8c9-0123-def0-234567890123"
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Forbidden (customer only)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/favorites/ids", ...customerOnly, favoriteController.listFavoriteIds);

/**
 * @swagger
 * /favorites:
 *   post:
 *     tags: [Favorites]
 *     summary: Add an artist to patron's favorites
 *     description: Idempotent — returns success if already favorited. Artist must exist (typically verified artists from discovery).
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [artistId]
 *             properties:
 *               artistId:
 *                 type: string
 *                 format: uuid
 *                 description: ArtistProfile.id from discovery APIs
 *                 example: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *           example:
 *             artistId: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *     responses:
 *       200:
 *         description: Artist added to favorites
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 favorited: true
 *                 artistId: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *                 message: Artist added to your saved favorites
 *       400:
 *         description: Missing artistId
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Forbidden (customer only)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/favorites",
  ...customerOnly,
  validate(addFavoriteBodySchema),
  favoriteController.addFavorite,
);

/**
 * @swagger
 * /favorites/{artistId}:
 *   post:
 *     tags: [Favorites]
 *     summary: Add an artist to patron's favorites by URL param
 *     description: Same behavior as `POST /favorites` with body; `artistId` comes from the path.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: artistId
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid }
 *         example: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *     responses:
 *       200:
 *         description: Artist added to favorites
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 favorited: true
 *                 artistId: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *                 message: Artist added to your saved favorites
 *       400:
 *         description: Missing artistId
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/favorites/:artistId", ...customerOnly, favoriteController.addFavorite);

/**
 * @swagger
 * /favorites/{artistId}:
 *   delete:
 *     tags: [Favorites]
 *     summary: Remove an artist from patron's favorites
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: artistId
 *         required: true
 *         description: ArtistProfile.id UUID
 *         schema: { type: string, format: uuid }
 *         example: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *     responses:
 *       200:
 *         description: Artist removed from favorites
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 favorited: false
 *                 artistId: "c3d4e5f6-a7b8-9012-cdef-123456789012"
 *                 message: Artist removed from your saved favorites
 *       400:
 *         description: Missing artistId
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.delete("/favorites/:artistId", ...customerOnly, favoriteController.removeFavorite);

export default router;