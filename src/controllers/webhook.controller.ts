import type { Request, Response } from "express";
import { verifyWebhookSignature } from "../lib/razorpay";
import * as paymentService from "../services/payment.service";
import { ApiError } from "../utils/apiError";
import { sendSuccess } from "../utils/response";

/**
 * POST /api/v1/webhooks/razorpay
 * Expects raw JSON body (`express.raw({ type: "application/json" })`) so
 * HMAC verification matches Razorpay's exact payload bytes.
 */
export async function razorpayWebhook(req: Request, res: Response) {
  const signature = String(req.headers["x-razorpay-signature"] || "");
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(
        typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {}),
        "utf8",
      );

  if (!verifyWebhookSignature(rawBody, signature)) {
    throw new ApiError(401, "Invalid Razorpay webhook signature");
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody.toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "Invalid JSON webhook payload");
  }

  const result = await paymentService.handleRazorpayWebhook(parsed);
  sendSuccess(res, { ok: true, ...result });
}
