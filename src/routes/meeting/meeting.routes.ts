import { Router } from "express";
import { z } from "zod";
import * as meetingController from "../../controllers/meeting.controller";
import { authenticate } from "../../middleware/common.middleware";
import { MEETING_DURATIONS } from "../../utils/meetingStatus";
import { validate } from "../../utils/validate";

const router = Router();
const authed = [authenticate] as const;

const requestBodySchema = z.object({
  eventAt: z
    .string()
    .trim()
    .min(1, "eventAt is required")
    .refine((v) => !Number.isNaN(Date.parse(v)), "eventAt must be an ISO date-time"),
  durationMinutes: z.coerce
    .number()
    .int()
    .refine((v) => (MEETING_DURATIONS as readonly number[]).includes(v), {
      message: "durationMinutes must be 15, 30, 45 or 60",
    })
    .default(30),
  recordingConsent: z.boolean().default(false),
});

const decisionBodySchema = z.object({
  accept: z.boolean({ message: "accept must be true or false" }),
});

/**
 * @swagger
 * /conversations/{id}/meetings:
 *   post:
 *     tags: [Meetings]
 *     summary: Request a Zoom call in a conversation (either participant)
 *     description: |
 *       Creates a pending request. The other participant accepts or declines.
 *       Kalzo hosts every call; the Zoom meeting is created only on accept.
 *       Time must be 5 minutes to 60 days ahead and must not overlap another open call of either person.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *         description: Conversation id
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [eventAt]
 *             properties:
 *               eventAt: { type: string, format: date-time }
 *               durationMinutes: { type: integer, enum: [15, 30, 45, 60], default: 30 }
 *               recordingConsent: { type: boolean, default: false }
 *           example:
 *             eventAt: "2026-12-28T13:30:00.000Z"
 *             durationMinutes: 30
 *             recordingConsent: true
 *     responses:
 *       201:
 *         description: Request created
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 meeting:
 *                   id: mtg-uuid-1
 *                   conversation_id: conv-uuid-1
 *                   participant_name: DJ Nova
 *                   event_at: "2026-12-28T13:30:00.000Z"
 *                   duration_minutes: 30
 *                   status: pending
 *                   join_url: null
 *                   can_decide: false
 *                   can_cancel: true
 *       400:
 *         description: "Invalid time (code: MEETING_TOO_SOON or MEETING_TOO_FAR)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Conversation not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       409:
 *         description: "Time clash or too many pending requests (code: MEETING_TIME_CLASH or MEETING_TOO_MANY_PENDING)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/conversations/:id/meetings",
  ...authed,
  validate(requestBodySchema),
  meetingController.requestMeeting,
);

/**
 * @swagger
 * /meetings:
 *   get:
 *     tags: [Meetings]
 *     summary: List my calls across all conversations (paginated)
 *     description: |
 *       upcoming (default) = calls not yet ended, soonest first.
 *       past = ended calls, latest first.
 *       Status may be pending, scheduled, declined, cancelled, completed, setup_failed or expired (a request whose time passed without a reply).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 10 }
 *       - in: query
 *         name: scope
 *         schema: { type: string, enum: [upcoming, past], default: upcoming }
 *     responses:
 *       200:
 *         description: Calls page
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 meetings:
 *                   - id: mtg-uuid-1
 *                     conversation_id: conv-uuid-1
 *                     participant_name: Aarav
 *                     event_at: "2026-12-28T13:30:00.000Z"
 *                     duration_minutes: 30
 *                     status: scheduled
 *                     join_url: "https://us05web.zoom.us/j/123456789?pwd=abc"
 *                 pagination:
 *                   page: 1
 *                   limit: 10
 *                   totalCount: 1
 *                   totalPages: 1
 *                   hasNextPage: false
 *                   hasPrevPage: false
 */
router.get("/meetings", ...authed, meetingController.listMeetings);

/**
 * @swagger
 * /meetings/{id}/decision:
 *   post:
 *     tags: [Meetings]
 *     summary: Accept or decline a call request (the participant who did not request it)
 *     description: |
 *       Accept creates the Zoom meeting and returns join_url.
 *       If Zoom fails the call becomes setup_failed and accept can be retried.
 *     security:
 *       - bearerAuth: []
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
 *             required: [accept]
 *             properties:
 *               accept: { type: boolean }
 *           example:
 *             accept: true
 *     responses:
 *       200:
 *         description: Call scheduled or declined
 *       403:
 *         description: "Requester cannot decide (code: MEETING_NOT_DECIDER)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       409:
 *         description: "Already answered, expired or time clash (code: MEETING_ALREADY_DECIDED, MEETING_EXPIRED, MEETING_TIME_CLASH)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       502:
 *         description: "Zoom could not create the meeting (code: ZOOM_SETUP_FAILED)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       503:
 *         description: "Zoom is not configured on the server (code: ZOOM_NOT_CONFIGURED)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/meetings/:id/decision",
  ...authed,
  validate(decisionBodySchema),
  meetingController.decideMeeting,
);

/**
 * @swagger
 * /meetings/{id}/cancel:
 *   post:
 *     tags: [Meetings]
 *     summary: Cancel an open call before it starts (either participant)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Call cancelled
 *       404:
 *         description: Call not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       409:
 *         description: "Call already started or closed (code: MEETING_STARTED or MEETING_NOT_CANCELLABLE)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/meetings/:id/cancel", ...authed, meetingController.cancelMeeting);

export default router;
