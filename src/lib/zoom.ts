import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";
import { ApiError } from "../utils/apiError";

/**
 * Zoom Server-to-Server OAuth client. Kalzo's own Zoom account hosts every meeting;
 * patrons and artists join as guests through the join URL.
 */
const OAUTH_URL = "https://zoom.us/oauth/token";
const API_BASE = "https://api.zoom.us/v2";
const TIMEOUT_MS = 15_000;
/** Refresh the access token this long before Zoom says it expires (tokens last 1 hour). */
const TOKEN_SKEW_MS = 5 * 60_000;

let cachedToken: { value: string; expiresAt: number } | null = null;

export class ZoomApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly zoomCode: number | undefined,
    message: string,
  ) {
    super(message);
    this.name = "ZoomApiError";
  }
}

export function isZoomConfigured(): boolean {
  return Boolean(env.ZOOM_ACCOUNT_ID && env.ZOOM_CLIENT_ID && env.ZOOM_CLIENT_SECRET);
}

function requireCredentials() {
  if (!env.ZOOM_ACCOUNT_ID || !env.ZOOM_CLIENT_ID || !env.ZOOM_CLIENT_SECRET) {
    throw new ApiError(
      503,
      "Video calls aren't set up yet. Please try again later.",
      "ZOOM_NOT_CONFIGURED",
    );
  }
  return {
    accountId: env.ZOOM_ACCOUNT_ID,
    clientId: env.ZOOM_CLIENT_ID,
    clientSecret: env.ZOOM_CLIENT_SECRET,
  };
}

async function timedFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    throw new ZoomApiError(0, undefined, aborted ? "Zoom request timed out" : "Zoom unreachable");
  } finally {
    clearTimeout(timer);
  }
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - TOKEN_SKEW_MS) return cachedToken.value;

  const { accountId, clientId, clientSecret } = requireCredentials();
  const res = await timedFetch(
    `${OAUTH_URL}?grant_type=account_credentials&account_id=${encodeURIComponent(accountId)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
    },
  );
  const json = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    reason?: string;
    error?: string;
  } | null;

  if (!res.ok || !json?.access_token) {
    throw new ZoomApiError(res.status, undefined, json?.reason || json?.error || "Token request failed");
  }
  cachedToken = {
    value: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in ?? 3600) * 1000,
  };
  return cachedToken.value;
}

async function zoomApi<T>(
  path: string,
  init: { method: string; body?: unknown },
  retried = false,
): Promise<T | null> {
  const token = await getAccessToken();
  const res = await timedFetch(`${API_BASE}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });

  // Token revoked/rotated early: fetch a fresh one once.
  if (res.status === 401 && !retried) {
    cachedToken = null;
    return zoomApi<T>(path, init, true);
  }
  if (res.status === 204) return null;

  const raw = await res.text();
  let json: (T & { code?: number; message?: string }) | null = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    throw new ZoomApiError(res.status, json?.code, json?.message || `Zoom request failed (${res.status})`);
  }
  return json;
}

export type ZoomMeeting = { id: string; joinUrl: string; passcode: string | null };

/** Zoom wants UTC "yyyy-MM-ddTHH:mm:ssZ" (no milliseconds). */
function zoomTime(date: Date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export async function createZoomMeeting(input: {
  topic: string;
  startTime: Date;
  durationMinutes: number;
  agenda?: string;
}): Promise<ZoomMeeting> {
  const created = await zoomApi<{ id?: number | string; join_url?: string; password?: string }>(
    "/users/me/meetings",
    {
      method: "POST",
      body: {
        topic: input.topic.slice(0, 200),
        type: 2, // scheduled meeting
        start_time: zoomTime(input.startTime),
        duration: input.durationMinutes,
        timezone: "Asia/Kolkata",
        agenda: input.agenda?.slice(0, 2000),
        settings: {
          // Nobody from Kalzo joins, so guests must be able to start the call themselves.
          join_before_host: true,
          jbh_time: 0,
          waiting_room: false,
          approval_type: 2, // no registration
          meeting_authentication: false,
          host_video: false,
          participant_video: true,
          mute_upon_entry: false,
          // Cloud recording needs a paid Zoom plan; switch to "cloud" after upgrading.
          auto_recording: "none",
        },
      },
    },
  );

  if (!created?.id || !created.join_url) {
    throw new ZoomApiError(502, undefined, "Zoom returned no meeting id or join URL");
  }
  return {
    id: String(created.id),
    joinUrl: created.join_url,
    passcode: created.password ?? null,
  };
}

/** Best effort: a meeting that's already gone (404 / code 3001) counts as deleted. */
export async function deleteZoomMeeting(zoomMeetingId: string): Promise<void> {
  try {
    await zoomApi(`/meetings/${encodeURIComponent(zoomMeetingId)}`, { method: "DELETE" });
  } catch (err) {
    if (err instanceof ZoomApiError && (err.status === 404 || err.zoomCode === 3001)) return;
    throw err;
  }
}

// ─── Webhooks ────────────────────────────────────────────────────────────────

function hmacHex(message: string): string {
  return createHmac("sha256", env.ZOOM_WEBHOOK_SECRET ?? "").update(message).digest("hex");
}

/** Webhooks older than this are rejected (replay protection). */
const WEBHOOK_MAX_AGE_MS = 5 * 60_000;

/** x-zm-signature must equal "v0=" + HMAC_SHA256(secret, "v0:{timestamp}:{rawBody}"). */
export function verifyZoomWebhook(rawBody: string, timestamp: string, signature: string): boolean {
  if (!env.ZOOM_WEBHOOK_SECRET || !timestamp || !signature) return false;

  const tsMs = Number(timestamp) * (timestamp.length <= 10 ? 1000 : 1);
  if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > WEBHOOK_MAX_AGE_MS) return false;

  const expected = Buffer.from(`v0=${hmacHex(`v0:${timestamp}:${rawBody}`)}`);
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Reply Zoom expects for `endpoint.url_validation` when the webhook URL is saved. */
export function zoomUrlValidationResponse(plainToken: string) {
  return { plainToken, encryptedToken: hmacHex(plainToken) };
}
