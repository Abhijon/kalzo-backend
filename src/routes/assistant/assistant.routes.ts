import { Router } from "express";
import { z } from "zod";
import * as assistantController from "../../controllers/assistant.controller";
import { optionalAuthenticate } from "../../middleware/common.middleware";
import { validate } from "../../utils/validate";

const router = Router();

const MAX_TOTAL_CHARS = 16_000;

const chatSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z
          .string()
          .trim()
          .min(1, "Message cannot be empty")
          .max(4000, "Message is too long"),
      }),
    )
    .min(1, "Send a message to start")
    .max(20, "This chat is too long. Please start a new chat.")
    .refine((m) => m[m.length - 1]?.role === "user", "The last message must be from you")
    .refine(
      (m) => m.reduce((n, x) => n + x.content.length, 0) <= MAX_TOTAL_CHARS,
      "This chat is too long. Please start a new chat.",
    ),
  page: z.string().trim().max(200).optional(),
});

/**
 * @swagger
 * /support/assistant/chat:
 *   post:
 *     tags: [Support]
 *     summary: Ask the Kalzo Desk assistant (AI chatbot via OpenRouter)
 *     description: |
 *       Public — works logged in or out. With a bearer token the assistant knows whether the
 *       user is a patron or an artist. Send the recent chat (oldest first, last message from the user).
 *       Rate limit: 20 messages per 10 minutes per user (or per IP when logged out).
 *
 *       Answers only — it never creates tickets. When a person is needed, the reply explains
 *       how to raise a ticket on Kalzo Desk.
 *     security: [{ bearerAuth: [] }, {}]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [messages]
 *             properties:
 *               messages:
 *                 type: array
 *                 maxItems: 20
 *                 items:
 *                   type: object
 *                   required: [role, content]
 *                   properties:
 *                     role: { type: string, enum: [user, assistant] }
 *                     content: { type: string, maxLength: 4000 }
 *               page: { type: string, description: Path the chat was opened on, e.g. /bookings }
 *           example:
 *             messages:
 *               - role: user
 *                 content: How does the arrival code work?
 *             page: /bookings
 *     responses:
 *       200:
 *         description: Assistant reply
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 reply: When your artist arrives, give them the six-digit arrival code from your booking…
 *       400:
 *         description: Invalid chat payload
 *       429:
 *         description: "Too many messages (code: ASSISTANT_RATE_LIMITED)"
 *       502:
 *         description: "Model call failed (code: ASSISTANT_FAILED)"
 *       503:
 *         description: "Assistant not configured or busy (code: ASSISTANT_UNAVAILABLE or ASSISTANT_BUSY)"
 *       504:
 *         description: Model took too long
 */
router.post(
  "/support/assistant/chat",
  optionalAuthenticate,
  validate(chatSchema),
  assistantController.chat,
);

export default router;
