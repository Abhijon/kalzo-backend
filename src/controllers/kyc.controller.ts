import type { Request, Response } from "express";
import { z } from "zod";
import { env } from "../config/env";
import * as kycService from "../services/kyc.service";
import { toFlatArtist } from "../utils/artistResponse";
import { ApiError } from "../utils/apiError";
import { sendSuccess } from "../utils/response";

const initiateSchema = z.object({
  platform: z.enum(["mobile", "web"]).optional(),
});

const completeSchema = z.object({
  clientId: z.string().trim().min(1),
});

const webhookSchema = z.object({
  client_id: z.string().trim().min(1),
  status: z.string().trim().optional(),
  type: z.string().trim().optional(),
});

function resolveMobileCallbackUrl(req: Request): string | undefined {
  const configuredOrigin = env.PUBLIC_API_URL?.replace(/\/$/, "");
  if (configuredOrigin) {
    return `${configuredOrigin}/api/v1/artist/kyc/digilocker/callback`;
  }
  const host = req.get("x-forwarded-host") ?? req.get("host");
  if (!host) return undefined;
  const proto =
    (req.get("x-forwarded-proto") ?? req.protocol ?? "https")
      .split(",")[0]
      ?.trim() || "https";
  return `${proto}://${host}/api/v1/artist/kyc/digilocker/callback`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** POST /artist/kyc/digilocker/initiate — start Digilocker Via Link session */
export async function initiateDigilocker(req: Request, res: Response) {
  const parsed = initiateSchema.safeParse(req.body ?? {});
  const platform = parsed.success ? parsed.data.platform : undefined;
  const redirectUrl =
    platform === "mobile" ? resolveMobileCallbackUrl(req) : undefined;

  const { profile, session } = await kycService.initiateDigilocker(
    req.user!.id,
    { redirectUrl },
  );
  sendSuccess(res, {
    message: "Digilocker KYC session created. Open the URL or pass token to Digiboost SDK.",
    session,
    profile: toFlatArtist(profile),
  });
}

/**
 * GET /artist/kyc/digilocker/callback
 * Mobile-only Surepass redirect bridge that hands off cleanly to `kalzo://kyc/digilocker/return`
 * instead of routing users back onto the marketing website.
 */
export function digilockerMobileCallback(req: Request, res: Response) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === "string" && value.trim()) {
      params.set(key, value.trim());
    }
  }
  const query = params.toString();
  const deepLink = `kalzo://kyc/digilocker/return${query ? `?${query}` : ""}`;
  const safeDeepLink = escapeHtmlAttr(deepLink);
  const safeDeepLinkJson = JSON.stringify(deepLink);

  res.status(200).type("html").send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Returning to Kalzo…</title>
  <style>
    body { margin:0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background:#FCF8F0; color:#2C1D17; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:24px; text-align:center; }
    .card { max-width:360px; width:100%; background:#F6EEDD; border:1px solid #D8CBB7; border-radius:18px; padding:28px 24px; }
    h1 { font-size:20px; margin:0 0 8px; }
    p { font-size:14px; color:#6B4C44; margin:0 0 20px; line-height:1.45; }
    a.btn { display:inline-block; background:#2A1F1A; color:#F2E7D3; text-decoration:none; font-weight:600; font-size:15px; padding:13px 22px; border-radius:999px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Returning to Kalzo</h1>
    <p>Verification response received. Tap below if the Kalzo app doesn't open automatically.</p>
    <a class="btn" href="${safeDeepLink}">Open Kalzo App</a>
  </div>
  <script>
    window.location.replace(${safeDeepLinkJson});
  </script>
</body>
</html>`);
}

/** GET /artist/kyc/status */
export async function getStatus(req: Request, res: Response) {
  const kyc = await kycService.getKycStatus(req.user!.id);
  sendSuccess(res, { kyc });
}

/**
 * POST /artist/kyc/digilocker/complete
 * Call after frontend Digilocker success (or after redirect) with client_id.
 */
export async function completeDigilocker(req: Request, res: Response) {
  const parsed = completeSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "clientId is required");

  const profile = await kycService.completeKyc(parsed.data.clientId, {
    userId: req.user!.id,
  });
  sendSuccess(res, {
    message: "KYC completed.",
    profile: toFlatArtist(profile),
  });
}

/** POST /webhooks/surepass — Surepass Digilocker status callback (public) */
export async function surepassWebhook(req: Request, res: Response) {
  const parsed = webhookSchema.safeParse(req.body);
  if (!parsed.success) throw new ApiError(400, "Invalid webhook payload");

  const profile = await kycService.handleSurepassWebhook(parsed.data);
  sendSuccess(res, {
    message: "Webhook processed.",
    profile: profile ? toFlatArtist(profile) : null,
  });
}
