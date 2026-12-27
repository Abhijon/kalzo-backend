import type { Request, Response } from "express";
import { z } from "zod";
import * as authService from "../services/auth.service";
import * as mediaService from "../services/media.service";
import { env } from "../config/env";
import { signToken } from "../lib/jwt";
import { ApiError } from "../utils/apiError";
import { toFlatArtist } from "../utils/artistResponse";
import { toCustomerProfileDto } from "../utils/customerResponse";
import { assertCanSendOtp, markOtpSent, OTP_COOLDOWN_SECONDS } from "../utils/otpCooldown";
import { sendSuccess } from "../utils/response";
import { AUTH_ERROR_CODES } from "../utils/signupGate";
import { toPublicUser } from "../utils/user";
import { prisma } from "../lib/prisma";
import { ROLES, type RoleName } from "../utils/roles";

const PORTAL_ROLES = [ROLES.CUSTOMER, ROLES.ARTIST] as const;

/**
 * Customer portal must only log in CUSTOMER accounts; artist portal only ARTIST.
 * Prevents cross-portal sign-in with the same email.
 */
function assertPortalRole(
  accountRole: string | undefined,
  requestedRaw: unknown,
) {
  const requested = String(requestedRaw ?? "")
    .trim()
    .toUpperCase() as RoleName;
  if (!(PORTAL_ROLES as readonly string[]).includes(requested)) {
    throw new ApiError(400, "role must be CUSTOMER or ARTIST");
  }

  const account = String(accountRole ?? "").toUpperCase();
  if (account === requested) return;

  if (account === ROLES.ARTIST) {
    throw new ApiError(
      403,
      "This email is registered as an artist. Please log in from the artist app.",
      AUTH_ERROR_CODES.WRONG_PORTAL,
    );
  }
  if (account === ROLES.CUSTOMER) {
    throw new ApiError(
      403,
      "This email is registered as a customer. Please log in from the customer app.",
      AUTH_ERROR_CODES.WRONG_PORTAL,
    );
  }
  throw new ApiError(403, "This account can't log in here.", AUTH_ERROR_CODES.WRONG_PORTAL);
}

function accountNotFound(): never {
  throw new ApiError(
    404,
    "We couldn't find an account with this email. Please check it, or sign up to create one.",
    AUTH_ERROR_CODES.ACCOUNT_NOT_FOUND,
  );
}

/** Request an OTP for login. Email OTP comes later; for now the static OTP is used. */
export async function login(req: Request, res: Response) {
  const email = String(req.body.email).trim().toLowerCase();

  const found = await authService.findUserByEmail(email);
  if (!found) accountNotFound();

  assertPortalRole(found.role?.name, req.body.role);

  // isActive = OTP verified. An unverified account must finish signup (signup resumes it).
  if (!found.isActive) {
    throw new ApiError(
      403,
      "You haven't finished signing up with this email yet. Please sign up again with the same email to get a new code and verify your account.",
      AUTH_ERROR_CODES.SIGNUP_INCOMPLETE,
    );
  }

  assertCanSendOtp(email);
  markOtpSent(email);

  sendSuccess(res, {
    message: "OTP sent. Enter the code to log in.",
    email: found.email,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
  });
}

/**
 * Resend OTP after signup or login. Same static OTP for now; email delivery comes later.
 * Works for unverified accounts too — this is the OTP screen's resend button after signup.
 */
export async function resendOtp(req: Request, res: Response) {
  const email = String(req.body.email).trim().toLowerCase();

  const found = await authService.findUserByEmail(email);
  if (!found) accountNotFound();

  assertPortalRole(found.role?.name, req.body.role);

  assertCanSendOtp(email);
  markOtpSent(email);

  sendSuccess(res, {
    message: "OTP resent. Enter the code to continue.",
    email: found.email,
    cooldownSeconds: OTP_COOLDOWN_SECONDS,
  });
}

export async function getMe(req: Request, res: Response) {
  const found = await authService.findUserWithProfileById(req.user!.id);
  if (!found) throw new ApiError(404, "User not found");

  const { customerProfile, artistProfile, ...user } = found;
  const profile = customerProfile
    ? toCustomerProfileDto(customerProfile)
    : artistProfile
      ? toFlatArtist({
          ...artistProfile,
          user: { id: user.id, email: user.email, isActive: user.isActive },
        })
      : null;

  sendSuccess(res, {
    user: toPublicUser(user),
    profile,
  });
}

const blankToUndefined = (v: unknown) =>
  typeof v === "string" && v.trim() === "" ? undefined : v;

const customerProfilePatchSchema = z.object({
  fullName: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1, "Full name is required").max(100).optional(),
  ),
  location: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1, "Location is required").max(120).optional(),
  ),
  customerType: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1, "Client type is required").max(80).optional(),
  ),
  reasonForBooking: z.preprocess(
    blankToUndefined,
    z.string().trim().min(1, "Reason for booking is required").max(160).optional(),
  ),
  businessName: z.string().trim().max(120).nullable().optional(),
  mobileNumber: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .transform((v) => v.replace(/^(\+91|91)[\s-]?/, "").replace(/\s+/g, ""))
      .pipe(z.string().regex(/^\d{10}$/, "Mobile number must be 10 digits"))
      .optional(),
  ),
  photoPath: z.string().trim().max(500).nullable().optional(),
  artPhotoPath: z.string().trim().max(500).nullable().optional(),
});

export async function updateMe(req: Request, res: Response) {
  const userId = req.user!.id;
  const user = await authService.findUserWithProfileById(userId);
  if (!user) throw new ApiError(404, "User not found");

  const role = user.role?.name;
  if (role === ROLES.CUSTOMER) {
    const rawBody = { ...(req.body ?? {}) };
    if (rawBody.photoPath === "") rawBody.photoPath = null;
    if (rawBody.artPhotoPath === "") rawBody.artPhotoPath = null;

    const parsed = customerProfilePatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiError(400, issue?.message ?? "Invalid profile fields");
    }

    const input = parsed.data;
    const keysToVerify: string[] = [];
    const oldKeysToDelete: string[] = [];
    const existing = user.customerProfile;

    if (
      input.photoPath !== undefined &&
      input.photoPath !== (existing?.photoPath ?? null)
    ) {
      if (input.photoPath) keysToVerify.push(input.photoPath);
      if (existing?.photoPath) oldKeysToDelete.push(existing.photoPath);
    }
    if (
      input.artPhotoPath !== undefined &&
      input.artPhotoPath !== (existing?.artPhotoPath ?? null)
    ) {
      if (input.artPhotoPath) keysToVerify.push(input.artPhotoPath);
      if (existing?.artPhotoPath) oldKeysToDelete.push(existing.artPhotoPath);
    }

    if (keysToVerify.length > 0) {
      await mediaService.assertOwnedMediaKeysExist(userId, keysToVerify);
    }

    const updateData = {
      ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
      ...(input.location !== undefined ? { location: input.location } : {}),
      ...(input.customerType !== undefined
        ? { customerType: input.customerType }
        : {}),
      ...(input.reasonForBooking !== undefined
        ? { reasonForBooking: input.reasonForBooking }
        : {}),
      ...(input.businessName !== undefined
        ? { businessName: input.businessName || null }
        : {}),
      ...(input.mobileNumber !== undefined
        ? { mobileNumber: input.mobileNumber }
        : {}),
      ...(input.photoPath !== undefined
        ? { photoPath: input.photoPath || null }
        : {}),
      ...(input.artPhotoPath !== undefined
        ? { artPhotoPath: input.artPhotoPath || null }
        : {}),
    };

    const updated = await prisma.customerProfile.upsert({
      where: { userId },
      create: {
        userId,
        fullName: input.fullName ?? "Patron",
        location: input.location ?? "",
        customerType: input.customerType ?? "Individual / family",
        reasonForBooking: input.reasonForBooking ?? "",
        businessName: input.businessName ? input.businessName : null,
        mobileNumber: input.mobileNumber ?? "",
        photoPath: input.photoPath ? input.photoPath : null,
        artPhotoPath: input.artPhotoPath ? input.artPhotoPath : null,
      },
      update: updateData,
    });

    if (oldKeysToDelete.length > 0) {
      await mediaService.deleteMediaMany(oldKeysToDelete);
    }

    sendSuccess(res, {
      message: "Profile updated successfully",
      profile: toCustomerProfileDto(updated),
      user: toPublicUser(user),
    });
    return;
  }

  sendSuccess(res, {
    message: "Profile updated",
    profile: user.customerProfile
      ? toCustomerProfileDto(user.customerProfile)
      : user.artistProfile
        ? toFlatArtist({
            ...user.artistProfile,
            user: { id: user.id, email: user.email, isActive: user.isActive },
          })
        : null,
    user: toPublicUser(user),
  });
}

export async function deleteMe(req: Request, res: Response) {
  const { deletedKeys } = await authService.softDeleteUserAccount(req.user!.id);
  if (deletedKeys.length > 0) {
    await mediaService.deleteMediaMany(deletedKeys);
  }
  sendSuccess(res, { message: "Account deleted successfully." });
}

/**
 * Verify OTP for signup activation or login.
 * Activates the account on first success, then always returns a JWT.
 */
export async function verifyOtp(req: Request, res: Response) {
  const email = String(req.body.email).trim().toLowerCase();
  const { otp } = req.body as { otp: string };

  if (!env.STATIC_OTP_ENABLED) {
    throw new ApiError(503, "Verification codes are temporarily unavailable. Please try again later.");
  }

  const found = await authService.findUserByEmail(email);
  if (!found) accountNotFound();

  // Security gate: refuse token if portal role does not match the account.
  assertPortalRole(found.role?.name, req.body.role);

  if (otp !== env.STATIC_OTP) {
    throw new ApiError(
      400,
      "That code is incorrect. Please check it and try again.",
      AUTH_ERROR_CODES.INVALID_OTP,
    );
  }

  // Unverified accounts are allowed here on purpose: this is the step that activates them.

  const user = toPublicUser(found.isActive ? found : await authService.activateUser(found.id));
  const token = signToken({ id: user.id, email: user.email, role: user.role });

  sendSuccess(res, { token, user });
}
