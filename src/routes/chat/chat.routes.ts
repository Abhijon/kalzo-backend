import { Router } from "express";
import { z } from "zod";
import * as chatController from "../../controllers/chat.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ROLES } from "../../utils/roles";
import { validate } from "../../utils/validate";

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

/**
 * @swagger
 * /conversations:
 *   post:
 *     tags: [Chat]
 *     summary: Open or get a conversation with a verified artist (customer only)
 *     security:
 *       - bearerAuth: []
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
 *     security:
 *       - bearerAuth: []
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
 */
router.get("/conversations/:id", ...authed, chatController.getConversation);

/**
 * @swagger
 * /conversations/{id}/messages:
 *   get:
 *     tags: [Chat]
 *     summary: List messages in a conversation
 *     security:
 *       - bearerAuth: []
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
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200:
 *         description: Seen receipts updated
 *       403:
 *         description: Not a participant
 *       404:
 *         description: Conversation not found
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
 *     security:
 *       - bearerAuth: []
 */
router.post(
  "/conversations/:id/messages",
  ...authed,
  chatController.sendMessage,
);

export default router;
