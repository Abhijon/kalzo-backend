import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as availabilityController from "../../controllers/availability.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

const router = Router();
const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;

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

const setDaySchema = z
  .object({
    weekday: z.union([z.number().int().min(0).max(6), z.string()]).optional(),
    day: z.string().optional(),
    isActive: z.boolean(),
  })
  .refine((b) => b.weekday !== undefined || b.day !== undefined, {
    message: "weekday or day is required",
    path: ["weekday"],
  });

/**
 * @swagger
 * /artist/availability:
 *   get:
 *     tags: [Availability]
 *     summary: Artist — list Mon–Sun with isActive (recurring every week)
 *     description: |
 *       Returns seven rows (Sunday–Saturday). `isActive` is a recurring weekly pattern, not a single calendar date.
 *       Customers see the same weekdays on `GET /artists/{id}/availability` plus concrete `bookedDates` from bookings.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Seven weekdays; pattern carries to every week
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     days:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id: { type: string, format: uuid, description: ArtistAvailabilityDay.id }
 *                           weekday: { type: integer, minimum: 0, maximum: 6 }
 *                           day: { type: string, example: monday }
 *                           isActive: { type: boolean }
 *             example:
 *               success: true
 *               data:
 *                 days:
 *                   - id: "11111111-1111-1111-1111-111111111111"
 *                     weekday: 0
 *                     day: sunday
 *                     isActive: false
 *                   - id: "22222222-2222-2222-2222-222222222222"
 *                     weekday: 1
 *                     day: monday
 *                     isActive: true
 *                   - id: "33333333-3333-3333-3333-333333333333"
 *                     weekday: 2
 *                     day: tuesday
 *                     isActive: true
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Unauthorized }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Forbidden }
 */
router.get("/artist/availability", ...artistOnly, availabilityController.listMyAvailability);

/**
 * @swagger
 * /artist/availability/days:
 *   patch:
 *     tags: [Availability]
 *     summary: Artist — toggle a weekday available / unavailable
 *     description: |
 *       Recurring weekly pattern. Example Monday+Tuesday active stays active every week
 *       until you PATCH them again. weekday 0=Sunday … 6=Saturday, or day name "monday".
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [isActive]
 *             properties:
 *               weekday: { type: integer, minimum: 0, maximum: 6, example: 1 }
 *               day: { type: string, example: monday }
 *               isActive: { type: boolean, example: true }
 *           example:
 *             day: monday
 *             isActive: true
 *     responses:
 *       200:
 *         description: Weekday updated (returns the single day row)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     day:
 *                       type: object
 *                       properties:
 *                         id: { type: string, format: uuid, description: ArtistAvailabilityDay.id }
 *                         weekday: { type: integer }
 *                         day: { type: string }
 *                         isActive: { type: boolean }
 *             example:
 *               success: true
 *               data:
 *                 day:
 *                   id: "22222222-2222-2222-2222-222222222222"
 *                   weekday: 1
 *                   day: monday
 *                   isActive: true
 *       400:
 *         description: Invalid body — need weekday or day, and boolean isActive
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: weekday or day is required }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Unauthorized }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Forbidden }
 */
router.patch(
  "/artist/availability/days",
  ...artistOnly,
  validate(setDaySchema),
  availabilityController.setDayActive,
);

/**
 * @swagger
 * /artists/{id}/availability:
 *   get:
 *     tags: [Availability]
 *     summary: Public Mon–Sun availability for a verified artist
 *     description: |
 *       No authentication. Only **verified** artists are exposed.
 *       `bookedDates` lists `YYYY-MM-DD` dates with accepted/active bookings (customer calendar grey-out).
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *         example: c3d4e5f6-a7b8-9012-cdef-123456789012
 *     responses:
 *       200:
 *         description: Weekdays with isActive plus booked dates
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     artistId: { type: string, format: uuid }
 *                     days:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           weekday: { type: integer }
 *                           day: { type: string }
 *                           isActive: { type: boolean }
 *                     bookedDates:
 *                       type: array
 *                       items: { type: string, format: date }
 *             example:
 *               success: true
 *               data:
 *                 artistId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                 days:
 *                   - weekday: 1
 *                     day: monday
 *                     isActive: true
 *                   - weekday: 2
 *                     day: tuesday
 *                     isActive: false
 *                 bookedDates: ["2026-12-15", "2026-12-20"]
 *       400:
 *         description: Invalid artist id
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Must be a valid UUID }
 *       404:
 *         description: Artist not found or not verified
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Artist not found }
 */
router.get(
  "/artists/:id/availability",
  validateParams(uuidParam),
  availabilityController.listArtistPublicAvailability,
);

export default router;
