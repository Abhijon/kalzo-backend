import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as supportController from "../../controllers/support.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";

const router = Router();

const customerOrArtist = [authenticate, authorize(ROLES.CUSTOMER, ROLES.ARTIST)] as const;
const adminOrArtist = [authenticate, authorize(ROLES.ADMIN, ROLES.ARTIST)] as const;

const ticketIdParam = z.object({
  id: z.uuid("Ticket id must be a valid UUID"),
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
 * /support/tickets:
 *   post:
 *     tags: [Support]
 *     summary: Create a support ticket (customer or artist)
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [category, subject, body]
 *             properties:
 *               category:
 *                 type: string
 *                 enum: [Booking inquiry, Recent booking, Artist acceptance, Arrival or closing code, Payment, Cancellation or refund, Artist payout, Profile and reels, Identity verification, Other help]
 *               subject: { type: string, minLength: 1, maxLength: 500 }
 *               body: { type: string, minLength: 1, maxLength: 10000 }
 *               bookingId: { type: string, format: uuid, nullable: true, description: Optional related booking UUID }
 *           example:
 *             category: Payment
 *             subject: Advance not reflected
 *             body: I paid the advance 2 hours ago but booking still shows unpaid.
 *             bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *     responses:
 *       201:
 *         description: Ticket created (status pending)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: f1e2d3c4-b5a6-7890-abcd-ef1234567890
 *                   number: KZ-1001
 *                   category: Payment
 *                   subject: Advance not reflected
 *                   body: I paid the advance 2 hours ago but booking still shows unpaid.
 *                   status: pending
 *                   bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   createdAt: "2026-12-10T10:00:00.000Z"
 *                   updatedAt: "2026-12-10T10:00:00.000Z"
 */
router.post("/support/tickets", ...customerOrArtist, supportController.createTicket);

/**
 * @swagger
 * /support/tickets:
 *   get:
 *     tags: [Support]
 *     summary: List your support tickets (paginated)
 *     description: Optional filter by ticket status (pending or resolved).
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
 *         schema: { type: string, enum: [pending, resolved] }
 *     responses:
 *       200:
 *         description: Paginated ticket list
 */
router.get("/support/tickets", ...customerOrArtist, supportController.listMyTickets);

/**
 * @swagger
 * /support/tickets/{id}:
 *   get:
 *     tags: [Support]
 *     summary: Get your ticket detail with activity trail
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: SupportTicket.id UUID
 *         schema: { type: string, format: uuid, example: f1e2d3c4-b5a6-7890-abcd-ef1234567890 }
 *     responses:
 *       200:
 *         description: Ticket with activity array (chronological)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ticket:
 *                   id: f1e2d3c4-b5a6-7890-abcd-ef1234567890
 *                   number: KZ-1001
 *                   category: Payment
 *                   subject: Advance not reflected
 *                   body: I paid the advance 2 hours ago but booking still shows unpaid.
 *                   status: pending
 *                   bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                   activity:
 *                     - id: a9b8c7d6-e5f4-3210-abcd-9876543210fe
 *                       fromStatus: null
 *                       toStatus: pending
 *                       label: Note left at the desk
 *                       reason: null
 *                       actorUserId: d4e5f6a7-b8c9-0123-def0-234567890123
 *                       createdAt: "2026-12-10T10:00:00.000Z"
 *       404:
 *         description: Ticket not found or not owned by caller
 */
router.get(
  "/support/tickets/:id",
  ...customerOrArtist,
  validateParams(ticketIdParam),
  supportController.getMyTicket,
);

/**
 * @swagger
 * /admin/support/tickets:
 *   get:
 *     tags: [Admin, Support]
 *     summary: List all support tickets (admin)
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
 *         schema: { type: string, enum: [pending, resolved] }
 *     responses:
 *       200:
 *         description: Paginated tickets with submitter email
 */
router.get(
  "/admin/support/tickets",
  ...adminOrArtist,
  supportController.listAdminTickets,
);

/**
 * @swagger
 * /admin/support/tickets/{id}:
 *   get:
 *     tags: [Admin, Support]
 *     summary: Get support ticket detail (admin)
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: SupportTicket.id UUID
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Ticket with user and full activity trail
 */
router.get(
  "/admin/support/tickets/:id",
  ...adminOrArtist,
  validateParams(ticketIdParam),
  supportController.getAdminTicket,
);

/**
 * @swagger
 * /admin/support/tickets/{id}/status:
 *   patch:
 *     tags: [Admin, Support]
 *     summary: Update ticket status (resolve or reopen)
 *     description: |
 *       When changing **resolved → pending**, `reason` is required (min 1 character).
 *       When **pending → resolved**, `reason` is optional.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: SupportTicket.id UUID
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status: { type: string, enum: [pending, resolved] }
 *               reason: { type: string, minLength: 1, maxLength: 5000 }
 *           examples:
 *             resolve:
 *               summary: Mark resolved (optional note)
 *               value: { status: resolved, reason: Refund processed in Razorpay. }
 *             reopen:
 *               summary: Reopen (reason required)
 *               value: { status: pending, reason: Customer reported issue persists. }
 *     responses:
 *       200:
 *         description: Updated ticket with activity trail
 *       400:
 *         description: Missing reopen reason or same status
 */
router.patch(
  "/admin/support/tickets/:id/status",
  ...adminOrArtist,
  validateParams(ticketIdParam),
  supportController.patchAdminTicketStatus,
);

export default router;