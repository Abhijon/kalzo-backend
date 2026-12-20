import { ApiError } from "./apiError";

/** Matches the frontend RESEND CODE timer in PatronGate. */
export const OTP_COOLDOWN_SECONDS = 60;

const lastSentAtByEmail = new Map<string, number>();

export function remainingCooldownSeconds(email: string): number {
  const lastSentAt = lastSentAtByEmail.get(email);
  if (lastSentAt == null) return 0;
  const elapsedMs = Date.now() - lastSentAt;
  const remainingMs = OTP_COOLDOWN_SECONDS * 1000 - elapsedMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export function assertCanSendOtp(email: string) {
  const remaining = remainingCooldownSeconds(email);
  if (remaining > 0) {
    throw new ApiError(429, `Please wait ${remaining}s before requesting another code`);
  }
}

export function markOtpSent(email: string) {
  lastSentAtByEmail.set(email, Date.now());
}

/**
 * Signup path: never blocks with 429. If a code was sent recently, keep that code and
 * return the time left so the frontend can show its resend timer; otherwise send a new one.
 * Returns the seconds until the user may request another code.
 */
export function sendOtpRespectingCooldown(email: string): number {
  const remaining = remainingCooldownSeconds(email);
  if (remaining > 0) return remaining;
  markOtpSent(email);
  return OTP_COOLDOWN_SECONDS;
}
