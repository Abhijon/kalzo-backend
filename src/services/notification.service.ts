import { env } from "../config/env";
import { getFirebaseMessaging } from "../lib/firebase";
import * as deviceService from "./device.service";

export type PushKind =
  | "booking"
  | "payment"
  | "rating"
  | "meeting"
  | "chat"
  | "support"
  | "system";

export type NotifyInput = {
  userId: string;
  kind: PushKind;
  title: string;
  body: string;
  bookingId?: string | null;
  conversationId?: string | null;
  ticketId?: string | null;
  data?: Record<string, string>;
  /** Web push only: drop the message if the device stays offline longer than this. */
  ttlSeconds?: number;
};

function frontendOrigin(): string {
  const fromEnv = env.FRONTEND_URL?.replace(/\/$/, "");
  if (fromEnv) return fromEnv;
  const first = String(env.CORS_ORIGIN || "")
    .split(",")
    .map((s) => s.trim())
    .find(Boolean);
  return (first || "http://localhost:8081").replace(/\/$/, "");
}

/** Relative deep link inside the Kalzo web app. */
export function pushPathFor(input: {
  audience?: string;
  bookingId?: string | null;
  conversationId?: string | null;
  ticketId?: string | null;
  explicitPath?: string | null;
}): string {
  const explicit = input.explicitPath?.trim() || "";
  if (explicit.startsWith("/")) return explicit;

  const ticketId = input.ticketId?.trim() || "";
  if (ticketId) return `/support?ticket=${encodeURIComponent(ticketId)}`;

  const conversationId = input.conversationId?.trim() || "";
  if (conversationId) return `/conversations/${conversationId}`;

  const bookingId = input.bookingId?.trim() || "";
  const audience = (input.audience || "").toLowerCase();
  if (audience === "artist") {
    return bookingId ? `/artist/bookings/${bookingId}` : "/artist";
  }
  if (audience === "customer") {
    return bookingId ? `/bookings/${bookingId}` : "/account";
  }
  if (bookingId) return `/bookings/${bookingId}`;
  return "/";
}

/**
 * Send FCM push to all of the user's registered devices.
 * No in-app inbox — push only. Never throws (booking/payment must not fail).
 */
export async function notifyUser(input: NotifyInput) {
  console.log("[fcm] notifyUser called", {
    userId: input.userId,
    kind: input.kind,
    title: input.title,
    bookingId: input.bookingId ?? null,
    audience: input.data?.audience ?? null,
  });

  try {
    const messaging = getFirebaseMessaging();
    if (!messaging) {
      console.warn("[fcm] SKIPPED — Firebase Admin not configured");
      return { sent: 0, skipped: true as const };
    }

    const devices = await deviceService.listTokensForUser(input.userId);
    console.log(
      `[fcm] devices for user ${input.userId}: count=${devices.length}`,
      devices.map((d) => ({
        platform: d.platform,
        tokenPreview: `${d.token.slice(0, 12)}…${d.token.slice(-6)}`,
      })),
    );

    if (!devices.length) {
      console.warn(
        `[fcm] NO TOKENS for user ${input.userId} — they must login on that browser and get POST /devices 200`,
      );
      return { sent: 0, skipped: false as const };
    }

    const path = pushPathFor({
      audience: input.data?.audience,
      bookingId: input.bookingId,
      conversationId: input.conversationId ?? input.data?.conversationId,
      ticketId: input.ticketId ?? input.data?.ticketId,
      explicitPath: input.data?.url || input.data?.path,
    });
    const absoluteLink = `${frontendOrigin()}${path}`;

    const data: Record<string, string> = {
      type: input.kind,
      title: input.title,
      body: input.body,
      url: path,
      path,
      // Relative for SPA; absolute as fallback when SW/browser only keep `link`
      link: absoluteLink,
      ...(input.bookingId ? { bookingId: input.bookingId } : {}),
      ...(input.ticketId || input.data?.ticketId
        ? { ticketId: input.ticketId || input.data?.ticketId || "" }
        : {}),
      ...(input.conversationId || input.data?.conversationId
        ? {
            conversationId:
              input.conversationId || input.data?.conversationId || "",
          }
        : {}),
      ...(input.data ?? {}),
    };

    console.log("[fcm] deep link", { path, absoluteLink });

    const invalid: string[] = [];
    let sent = 0;

    const collapseKey = input.bookingId
      ? `kalzo-booking-${input.bookingId}`
      : input.conversationId || input.data?.conversationId
        ? `kalzo-chat-${input.conversationId || input.data?.conversationId}`
        : input.ticketId || input.data?.ticketId
          ? `kalzo-support-${input.ticketId || input.data?.ticketId}`
          : undefined;

    await Promise.all(
      devices.map(async (d) => {
        try {
          console.log("[fcm] sending to", d.platform, `${d.token.slice(0, 12)}…`);
          const messageId =
            d.platform === "ios"
              ? await messaging.send({
                  token: d.token,
                  notification: {
                    title: input.title,
                    body: input.body,
                  },
                  data,
                  apns: {
                    headers: {
                      "apns-priority": "10",
                      ...(collapseKey ? { "apns-collapse-id": collapseKey } : {}),
                    },
                    payload: {
                      aps: {
                        alert: {
                          title: input.title,
                          body: input.body,
                        },
                        sound: "default",
                        "mutable-content": 1,
                        ...(collapseKey ? { "thread-id": collapseKey } : {}),
                      },
                    },
                  },
                })
              : d.platform === "android"
                ? await messaging.send({
                    token: d.token,
                    notification: {
                      title: input.title,
                      body: input.body,
                    },
                    data,
                    android: {
                      priority: "high",
                      ...(collapseKey ? { collapseKey } : {}),
                      notification: {
                        channelId: "kalzo_notifications",
                        sound: "default",
                        clickAction: "FLUTTER_NOTIFICATION_CLICK",
                        ...(collapseKey ? { tag: collapseKey } : {}),
                      },
                    },
                  })
                : await messaging.send({
                    // Website only (desktop + Android/iOS Chrome) — webpush data payload
                    token: d.token,
                    data,
                    webpush: {
                      fcmOptions: { link: absoluteLink },
                      headers: {
                        Urgency: "high",
                        ...(input.ttlSeconds != null ? { TTL: String(input.ttlSeconds) } : {}),
                      },
                    },
                  });
          sent += 1;
          console.log("[fcm] SENT ok messageId=", messageId);
        } catch (err: unknown) {
          const code =
            (err as { code?: string })?.code ??
            (err as { errorInfo?: { code?: string } })?.errorInfo?.code;
          const message = err instanceof Error ? err.message : String(err);
          console.warn("[fcm] SEND FAILED", { code, message, platform: d.platform });
          if (
            code === "messaging/registration-token-not-registered" ||
            code === "messaging/invalid-registration-token"
          ) {
            invalid.push(d.token);
          }
        }
      }),
    );

    if (invalid.length) {
      console.warn(`[fcm] deleting ${invalid.length} invalid token(s)`);
      await deviceService.deleteTokens(invalid);
    }

    console.log(`[fcm] notifyUser done sent=${sent} invalid=${invalid.length}`);
    return { sent, skipped: false as const };
  } catch (err) {
    console.warn("[fcm] notifyUser crashed", err);
    return null;
  }
}
