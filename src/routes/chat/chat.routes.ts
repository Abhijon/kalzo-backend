import { Router } from "express";
import { z } from "zod";
import * as chatController from "../../controllers/chat.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";
import { hasPhoneNumber } from "../../utils/phoneFilter";

const router = Router();
const authed = [authenticate] as const;
const customerOnly = [authenticate, authorize(ROLES.CUSTOMER)] as const;

const openBodySchema = z.object({
  artistId: z.string().trim().min(1).optional(),
  artist: z.string().trim().min(1).optional(),
  artistProfileId: z.string().trim().min(1).optional(),
}).refine(
  (v) => Boolean(v.artistId || v.artist || v.artistProfileId),
  { message: "artistId is required" },
);
// Blocking phone number in chats
const sendMessageSchema = z.looseObject({
  body: z
    .string()
    .max(2000)
    .refine((text) => !hasPhoneNumber(text), "Sharing phone numbers is not allowed")
    .optional(), // media-only messages have no body
}); 
/**
 * @swagger
 * /conversations:
 *   post:
 *     tags: [Chat]
 *     summary: Open or get a conversation with a verified artist (customer only)
 *     description: |
 *       Idempotent — returns existing Conversation.id if patron already chatted with this artist.
 *       `artistId` may be ArtistProfile.id (preferred), or aliases `artist` / `artistProfileId`.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               artistId:
 *                 type: string
 *                 format: uuid
 *                 description: ArtistProfile.id from GET /artists/verified
 *               artistProfileId: { type: string, format: uuid }
 *               artist: { type: string, format: uuid }
 *           example:
 *             artistId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *     responses:
 *       200:
 *         description: Conversation opened or reused
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 id: conv-uuid-1
 *                 conversation:
 *                   id: conv-uuid-1
 *                   artist_id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   artist_profile_id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   customer_user_id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                   unread_count: 0
 *       400:
 *         description: Missing artistId or self-chat
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not a customer
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Artist not found or not verified
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/conversations",
  ...customerOnly,
  validate(openBodySchema),
  chatController.openConversation,
);

/**
 * @swagger
 * /conversations:
 *   get:
 *     tags: [Chat]
 *     summary: List conversations for the logged-in user
 *     description: Returns inbox rows for the patron or artist participant (not paginated).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Conversation list
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 conversations:
 *                   - id: conv-uuid-1
 *                     artist_profile_id: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     customer_user_id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                     participant_name: DJ Nova
 *                     latest_message: See you at 6pm!
 *                     unread_count: 2
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/conversations", ...authed, chatController.listConversations);

/**
 * @swagger
 * /conversations/{id}:
 *   get:
 *     tags: [Chat]
 *     summary: Get one conversation (participant only)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Conversation.id UUID
 *         schema: { type: string, format: uuid, example: conv-uuid-1 }
 *     responses:
 *       200:
 *         description: Conversation header
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data:
 *                   type: object
 *                   properties:
 *                     conversation: { $ref: '#/components/schemas/Conversation' }
 *                     userId: { type: string, format: uuid, description: Caller User.id }
 *       403:
 *         description: Not a participant
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Conversation not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/conversations/:id", ...authed, chatController.getConversation);

/**
 * @swagger
 * /conversations/{id}/messages:
 *   get:
 *     tags: [Chat]
 *     summary: List messages in a conversation
 *     description: |
 *       Returns chronological messages (oldest → newest). Marks conversation seen for the caller.
 *       Optional `before` message id for cursor pagination; `limit` default 50, max 100.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Conversation.id UUID
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *       - in: query
 *         name: before
 *         description: ChatMessage.id — load older messages
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Messages + conversation header
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 conversation:
 *                   id: conv-uuid-1
 *                   unread_count: 0
 *                 messages:
 *                   - id: msg-uuid-1
 *                     conversation_id: conv-uuid-1
 *                     sender_id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                     body: Hi, are you free on the 24th?
 *                     created_at: "2026-11-20T10:00:00.000Z"
 *                     seen_by_peer: true
 *                 meetings: []
 *       404:
 *         description: Conversation not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get(
  "/conversations/:id/messages",
  ...authed,
  chatController.listMessages,
);

/**
 * @swagger
 * /conversations/{id}/seen:
 *   post:
 *     tags: [Chat]
 *     summary: Mark conversation messages as seen by the current participant
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Conversation.id UUID
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Seen receipts updated
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ok: true
 *                 seen_at: "2026-11-20T10:05:00.000Z"
 *       403:
 *         description: Not a participant
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Conversation not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/conversations/:id/seen",
  ...authed,
  chatController.markSeen,
);

/**
 * @swagger
 * /conversations/{id}/messages:
 *   post:
 *     tags: [Chat]
 *     summary: Send a message
 *     description: |
 *       Text and/or media. Upload chat media via POST /media/uploads with purpose chatImage or chatVideo,
 *       then send `mediaPath` + `mediaMime`, or `media` array of `{ path, mime }` (max 8).
 *       Off-platform contact details in body are rejected.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Conversation.id UUID
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               body: { type: string, maxLength: 2000 }
 *               mediaPath: { type: string, description: S3 key from /media/uploads }
 *               imagePath: { type: string, description: Alias for mediaPath }
 *               mediaMime: { type: string, example: image/jpeg }
 *               media:
 *                 type: array
 *                 maxItems: 8
 *                 items:
 *                   type: object
 *                   properties:
 *                     path: { type: string }
 *                     mime: { type: string }
 *           example:
 *             body: Looking forward to the event!
 *     responses:
 *       200:
 *         description: Message sent
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 ok: true
 *                 message:
 *                   id: msg-uuid-2
 *                   conversation_id: conv-uuid-1
 *                   sender_id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                   body: Looking forward to the event!
 *                   created_at: "2026-11-20T10:06:00.000Z"
 *       400:
 *         description: Empty body, policy violation, or invalid media
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Conversation not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/conversations/:id/messages",
  ...authed,
  validate(sendMessageSchema),
  chatController.sendMessage,
);

export default router;
