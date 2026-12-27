import { ApiError } from "./apiError";
import { ROLES, type RoleName } from "./roles";

/** Machine-readable codes the frontend can branch on (message is always user-facing). */
export const AUTH_ERROR_CODES = {
  EMAIL_ALREADY_REGISTERED: "EMAIL_ALREADY_REGISTERED",
  EMAIL_REGISTERED_OTHER_ROLE: "EMAIL_REGISTERED_OTHER_ROLE",
  SIGNUP_PENDING_OTHER_ROLE: "SIGNUP_PENDING_OTHER_ROLE",
  SIGNUP_INCOMPLETE: "SIGNUP_INCOMPLETE",
  ACCOUNT_NOT_FOUND: "ACCOUNT_NOT_FOUND",
  WRONG_PORTAL: "WRONG_PORTAL",
  INVALID_OTP: "INVALID_OTP",
} as const;

type ExistingUser = {
  id: string;
  isActive: boolean;
  role: { name: string } | null;
} | null;

export type SignupGateResult = { mode: "new" } | { mode: "resume"; userId: string };

function roleLabel(role: string | undefined) {
  return role === ROLES.ARTIST ? "an artist" : role === ROLES.CUSTOMER ? "a customer" : "another account type";
}

/**
 * Decides what signup should do with an email:
 * - no account → create it
 * - unverified account (isActive = false) for the same role → resume: refresh details + resend OTP
 * - verified account, or an unverified one for the other role → clear 409
 */
export function resolveSignupGate(existing: ExistingUser, role: RoleName): SignupGateResult {
  if (!existing) return { mode: "new" };

  const existingRole = existing.role?.name;
  const sameRole = existingRole === role;

  if (existing.isActive) {
    if (sameRole) {
      throw new ApiError(
        409,
        "This email is already registered. Please log in instead.",
        AUTH_ERROR_CODES.EMAIL_ALREADY_REGISTERED,
      );
    }
    throw new ApiError(
      409,
      `This email is already registered as ${roleLabel(existingRole)}. Please use a different email to sign up as ${roleLabel(role)}.`,
      AUTH_ERROR_CODES.EMAIL_REGISTERED_OTHER_ROLE,
    );
  }

  if (!sameRole) {
    throw new ApiError(
      409,
      `This email was used to start signing up as ${roleLabel(existingRole)}, but it was never verified. Please finish that signup, or use a different email to sign up as ${roleLabel(role)}.`,
      AUTH_ERROR_CODES.SIGNUP_PENDING_OTHER_ROLE,
    );
  }

  return { mode: "resume", userId: existing.id };
}
