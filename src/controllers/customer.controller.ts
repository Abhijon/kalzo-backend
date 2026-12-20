import type { Request, Response } from "express";
import * as authService from "../services/auth.service";
import * as customerService from "../services/customer.service";
import * as roleService from "../services/role.service";
import { ApiError } from "../utils/apiError";
import { markOtpSent, OTP_COOLDOWN_SECONDS, sendOtpRespectingCooldown } from "../utils/otpCooldown";
import { resolveSignupGate } from "../utils/signupGate";
import { sendSuccess } from "../utils/response";
import { ROLES } from "../utils/roles";
import { toCustomerProfileDto } from "../utils/customerResponse";
import { toPublicUser } from "../utils/user";

type CustomerSignupBody = customerService.CustomerProfileInput & {
  email: string;
};

export async function signup(req: Request, res: Response) {
  const body = req.body as CustomerSignupBody;
  const email = body.email.trim().toLowerCase();

  const existing = await authService.findUserByEmail(email);
  const gate = resolveSignupGate(existing, ROLES.CUSTOMER);

  const profileInput: customerService.CustomerProfileInput = {
    fullName: body.fullName,
    location: body.location,
    customerType: body.customerType,
    reasonForBooking: (body.reasonForBooking ?? "").trim(),
    businessName: body.businessName,
    mobileNumber: body.mobileNumber,
    photoPath: body.photoPath?.trim() || undefined,
    artPhotoPath: body.artPhotoPath?.trim() || undefined,
  };

  // Signed up before but never verified the OTP: refresh details and send the code again.
  if (gate.mode === "resume") {
    const { customerProfile, ...resumed } = await customerService.resumeCustomerSignup(
      gate.userId,
      profileInput,
    );
    const cooldownSeconds = sendOtpRespectingCooldown(email);

    sendSuccess(res, {
      message:
        "You already started signing up with this email. Enter the OTP we sent to finish creating your account.",
      resumed: true,
      user: toPublicUser(resumed),
      profile: customerProfile ? toCustomerProfileDto(customerProfile) : null,
      cooldownSeconds,
    });
    return;
  }

  const role = await roleService.findRoleByName(ROLES.CUSTOMER);
  if (!role) throw new ApiError(500, "Customer role is missing from the roles table");

  const { customerProfile, ...created } = await customerService.createCustomer(
    email,
    role.id,
    profileInput,
  );

  markOtpSent(email);

  sendSuccess(
    res,
    {
      message: "Account created. Enter the OTP to verify your email and activate your account.",
      resumed: false,
      user: toPublicUser(created),
      profile: toCustomerProfileDto(customerProfile),
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
    },
    201,
  );
}
