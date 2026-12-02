import { Router } from "express";
import * as catalogController from "../../controllers/catalog.controller";

const router = Router();

/**
 * @swagger
 * /art-forms:
 *   get:
 *     tags: [Catalog]
 *     summary: List art form types and subtypes (public)
 *     description: |
 *       No authentication. Cached-friendly reference data for artist profile `discipline` / `subcategory`
 *       fields and customer filters on `GET /artists/verified` (`discipline`, `subcategory` query params).
 *     responses:
 *       200:
 *         description: Art forms catalog
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     artForms:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id: { type: string, format: uuid, description: ArtFormCatalog.id }
 *                           type: { type: string, example: Musicians }
 *                           subtypes:
 *                             type: array
 *                             items: { type: string }
 *                             example: ["Guitarist", "Tabla player"]
 *             example:
 *               success: true
 *               data:
 *                 artForms:
 *                   - id: "d4e5f6a7-b8c9-0123-def0-234567890123"
 *                     type: Musicians
 *                     subtypes: [Guitarist, Tabla player, Vocalist]
 *                   - id: "e5f6a7b8-c9d0-1234-ef01-345678901234"
 *                     type: Dancers
 *                     subtypes: [Classical, Bollywood, Contemporary]
 */
router.get("/art-forms", catalogController.listArtForms);

/**
 * @swagger
 * /locations:
 *   get:
 *     tags: [Catalog]
 *     summary: List Indian states and cities (public)
 *     description: |
 *       No authentication. Matches frontend `locations.json` shape.
 *       Use for artist `baseCity`, `currentCity`, `preferredCities`, and customer browse filters
 *       (`city` / `state` on `GET /artists/verified`).
 *     responses:
 *       200:
 *         description: Locations catalog
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     locations:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id: { type: string, format: uuid, description: LocationCatalog row id }
 *                           state: { type: string, example: Maharashtra }
 *                           name: { type: string, example: Maharashtra }
 *                           cities:
 *                             type: array
 *                             items: { type: string }
 *                             example: ["Mumbai", "Pune"]
 *             example:
 *               success: true
 *               data:
 *                 locations:
 *                   - id: "f6a7b8c9-d0e1-2345-f012-456789012345"
 *                     state: Maharashtra
 *                     name: Maharashtra
 *                     cities: [Mumbai, Pune, Nagpur]
 *                   - id: "a7b8c9d0-e1f2-3456-0123-567890123456"
 *                     state: Rajasthan
 *                     name: Rajasthan
 *                     cities: [Jaipur, Udaipur]
 */
router.get("/locations", catalogController.listLocations);

export default router;
