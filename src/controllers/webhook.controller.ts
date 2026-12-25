import type { Request, Response } from "express";
import { env } from "../config/env";
import { verifyWebhookSignature } from "../lib/razorpay";
import { verifyZoomWebhook, zoomUrlValidationResponse } from "../lib/zoom";
import * as meetingService from "../services/meeting.service";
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

/**
 * POST /api/v1/webhooks/zoom
 * Raw JSON body. Handles Zoom's endpoint URL validation and meeting.ended.
 * Responds with Zoom's expected bare JSON (not the Kalzo envelope).
 */
export async function zoomWebhook(req: Request, res: Response) {
  console.log("[zoom-webhook] ← request received", {
    at: new Date().toISOString(),
    contentType: req.headers["content-type"] ?? null,
    hasSignature: Boolean(req.headers["x-zm-signature"]),
    hasTimestamp: Boolean(req.headers["x-zm-request-timestamp"]),
  });

  if (!env.ZOOM_WEBHOOK_SECRET) {
    console.error("[zoom-webhook] ✗ ZOOM_WEBHOOK_SECRET is not set in .env — returning 503");
    throw new ApiError(503, "Zoom webhook is not configured", "ZOOM_NOT_CONFIGURED");
  }

  const rawBody = Buffer.isBuffer(req.body)
    ? req.body.toString("utf8")
    : typeof req.body === "string"
      ? req.body
      : JSON.stringify(req.body ?? {});

  let parsed: { event?: string; payload?: Record<string, unknown> };
  try {
    parsed = JSON.parse(rawBody) as typeof parsed;
  } catch {
    console.error("[zoom-webhook] ✗ body is not valid JSON — returning 400");
    throw new ApiError(400, "Invalid JSON webhook payload");
  }

  console.log("[zoom-webhook] event:", parsed.event ?? "(none)");

  // Zoom checks the endpoint by asking us to HMAC a random token with the secret.
  if (parsed.event === "endpoint.url_validation") {
    const plainToken = String(parsed.payload?.plainToken ?? "");
    if (!plainToken) throw new ApiError(400, "plainToken is required");
    console.log("[zoom-webhook] ✓ URL validation answered");
    res.status(200).json(zoomUrlValidationResponse(plainToken));
    return;
  }

  const timestamp = String(req.headers["x-zm-request-timestamp"] || "");
  const signature = String(req.headers["x-zm-signature"] || "");
  if (!verifyZoomWebhook(rawBody, timestamp, signature)) {
    const ageSec = timestamp ? Math.round((Date.now() - Number(timestamp) * 1000) / 1000) : null;
    console.error(
      "[zoom-webhook] ✗ signature check failed — returning 401. Check that the Zoom app's Secret Token equals ZOOM_WEBHOOK_SECRET.",
      { timestampAgeSeconds: ageSec },
    );
    throw new ApiError(401, "Invalid Zoom webhook signature");
  }

  console.log("[zoom-webhook] ✓ signature verified");

  const object = (parsed.payload?.object ?? {}) as {
    id?: string | number;
    topic?: string;
    start_time?: string;
    end_time?: string;
  };
  const zoomMeetingId = object.id != null ? String(object.id) : "";

  if (parsed.event === "meeting.started") {
    console.log("[zoom-webhook] ▶ meeting started", {
      zoomMeetingId,
      topic: object.topic ?? null,
      startTime: object.start_time ?? null,
    });
  } else if (parsed.event === "meeting.ended") {
    console.log("[zoom-webhook] ■ meeting ended", {
      zoomMeetingId,
      topic: object.topic ?? null,
      endTime: object.end_time ?? null,
    });
    if (zoomMeetingId) {
      const outcome = await meetingService.markEndedByZoomId(zoomMeetingId);
      console.log(
        outcome === "completed"
          ? "[zoom-webhook] ✓ Kalzo call marked completed"
          : outcome === "kept_open"
            ? "[zoom-webhook] • everyone left before the booked end — call stays confirmed so they can rejoin"
            : "[zoom-webhook] • no scheduled Kalzo call matched this Zoom meeting (already completed, cancelled, or not created by Kalzo)",
      );
    } else {
      console.warn("[zoom-webhook] • meeting.ended had no meeting id");
    }
  } else {
    console.log("[zoom-webhook] • event not handled by Kalzo, acknowledged");
  }

  res.status(200).json({ ok: true });
}
