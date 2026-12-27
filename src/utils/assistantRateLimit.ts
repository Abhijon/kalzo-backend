import { ApiError } from "./apiError";

/** Per user (or per IP when logged out): at most MAX messages in a rolling window. */
const WINDOW_MS = 10 * 60_000;
const MAX_MESSAGES = 20;

const hitsByKey = new Map<string, number[]>();

export function assertAssistantQuota(key: string) {
  const now = Date.now();
  const recent = (hitsByKey.get(key) ?? []).filter((t) => now - t < WINDOW_MS);

  if (recent.length >= MAX_MESSAGES) {
    const waitMs = WINDOW_MS - (now - recent[0]!);
    const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
    hitsByKey.set(key, recent);
    throw new ApiError(
      429,
      `You've sent a lot of messages. Please wait ${minutes} min, or raise a ticket on Kalzo Desk for help now.`,
      "ASSISTANT_RATE_LIMITED",
    );
  }

  recent.push(now);
  hitsByKey.set(key, recent);

  // Keep the map small: drop keys whose hits have all expired.
  if (hitsByKey.size > 5000) {
    for (const [k, times] of hitsByKey) {
      if (!times.some((t) => now - t < WINDOW_MS)) hitsByKey.delete(k);
    }
  }
}
