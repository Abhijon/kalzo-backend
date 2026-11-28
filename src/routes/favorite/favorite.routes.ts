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
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of favorite items with full flat artist details
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden (customer only)
 */
router.get("/favorites", ...customerOnly, favoriteController.listFavorites);

/**
 * @swagger
 * /favorites/ids:
 *   get:
 *     tags: [Favorites]
 *     summary: Get an array of favorited artist IDs for the logged-in patron
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Array of artist profile IDs
 */
router.get("/favorites/ids", ...customerOnly, favoriteController.listFavoriteIds);

/**
 * @swagger
 * /favorites:
 *   post:
 *     tags: [Favorites]
 *     summary: Add an artist to patron's favorites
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
 *               artistId: { type: string }
 *     responses:
 *       200:
 *         description: Artist added to favorites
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
 *     security:
 *       - bearerAuth: []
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
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Artist removed from favorites
 */
router.delete("/favorites/:artistId", ...customerOnly, favoriteController.removeFavorite);

export default router;
