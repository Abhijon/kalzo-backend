import { Router } from "express";
import { z } from "zod";
import * as authController from "../../controllers/auth.controller";
import { authenticate } from "../../middleware/common.middleware";
import { validate } from "../../utils/validate";

const router = Router();

const portalRoleSchema = z.enum(["CUSTOMER", "ARTIST"]);

const loginSchema = z.object({
  email: z.email(),
  role: portalRoleSchema,
});

const verifyOtpSchema = z.object({
  email: z.email(),
  otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits"),
  role: portalRoleSchema,
});

/**
 * @swagger
 * /login:
 *   post:
 *     tags: [Auth]
 *     summary: Request a login OTP (role-gated portal)
 *     description: |
 *       No password. `role` must match the account (CUSTOMER vs ARTIST).
 *       Artists cannot log in from the client portal and vice versa.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, role]
 *             properties:
 *               email: { type: string, format: email, example: rahul@example.com }
 *               role:
 *                 type: string
 *                 enum: [CUSTOMER, ARTIST]
 *                 description: Must match the account role (portal gate)
 *           example:
 *             email: rahul@example.com
 *             role: CUSTOMER
 *     responses:
 *       200:
 *         description: OTP ready (static OTP while STATIC_OTP_ENABLED)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LoginOtpResponse' }
 *             example:
 *               success: true
 *               data:
 *                 message: OTP sent. Enter the code to log in.
 *                 email: rahul@example.com
 *                 cooldownSeconds: 60
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: role must be CUSTOMER or ARTIST }
 *       403:
 *         description: |
 *           - `code: WRONG_PORTAL` — email belongs to the other portal role
 *           - `code: SIGNUP_INCOMPLETE` — signup was never OTP-verified; send the user to signup
 *             with the same email (signup resumes the account and resends the code)
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: "No account for this email (`code: ACCOUNT_NOT_FOUND`)"
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/login", validate(loginSchema), authController.login);

/**
 * @swagger
 * /resend-otp:
 *   post:
 *     tags: [Auth]
 *     summary: Resend the OTP after signup or login
 *     description: Same role gate as /login. 60s cooldown between sends.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, role]
 *             properties:
 *               email: { type: string, format: email }
 *               role: { type: string, enum: [CUSTOMER, ARTIST] }
 *           example:
 *             email: rahul@example.com
 *             role: CUSTOMER
 *     responses:
 *       200:
 *         description: OTP resent
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/LoginOtpResponse' }
 *             example:
 *               success: true
 *               data:
 *                 message: OTP resent. Enter the code to continue.
 *                 email: rahul@example.com
 *                 cooldownSeconds: 60
 *       403:
 *         description: Email belongs to the other portal role
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: No account for this email
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       429:
 *         description: Cooldown still active
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example: { success: false, message: Please wait before requesting another OTP }
 */
router.post("/resend-otp", validate(loginSchema), authController.resendOtp);

/**
 * @swagger
 * /verify-otp:
 *   post:
 *     tags: [Auth]
 *     summary: Verify OTP after signup or login and receive a JWT
 *     description: |
 *       Issues a JWT only when `role` matches the account.
 *       Uses the static OTP while STATIC_OTP_ENABLED is true.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, otp, role]
 *             properties:
 *               email: { type: string, format: email }
 *               otp: { type: string, pattern: '^\d{6}$', description: Static OTP 406200 when enabled }
 *               role: { type: string, enum: [CUSTOMER, ARTIST] }
 *           example:
 *             email: rahul@example.com
 *             otp: "406200"
 *             role: CUSTOMER
 *     responses:
 *       200:
 *         description: Verified and logged in — JWT + user returned
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/AuthResponse' }
 *             example:
 *               success: true
 *               data:
 *                 token: eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example
 *                 user:
 *                   id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                   email: rahul@example.com
 *                   role: CUSTOMER
 *                   isActive: true
 *       400:
 *         description: Invalid email or OTP
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Email belongs to the other portal role
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       503:
 *         description: Static OTP is disabled and email OTP is not available yet
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post("/verify-otp", validate(verifyOtpSchema), authController.verifyOtp);

/**
 * @swagger
 * /me:
 *   get:
 *     tags: [Auth]
 *     summary: Get the logged-in user and their profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Current user; profile is customer or artist profile depending on role
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/MeResponse' }
 *       401:
 *         description: Missing, invalid or expired token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: User no longer exists
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/me", authenticate, authController.getMe);

/**
 * @swagger
 * /me:
 *   patch:
 *     tags: [Auth]
 *     summary: Update the logged-in user's profile fields
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             description: CUSTOMER — fullName, location, customerType, reasonForBooking, businessName, mobileNumber
 *             properties:
 *               fullName: { type: string }
 *               location: { type: string }
 *               customerType: { type: string }
 *               reasonForBooking: { type: string }
 *               businessName: { type: string, nullable: true }
 *               mobileNumber: { type: string, pattern: '^\\d{10}$' }
 *           example:
 *             fullName: Rahul Sharma
 *             location: Pune
 *             mobileNumber: "9876543210"
 *     responses:
 *       200:
 *         description: Updated user + profile
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 message: Profile updated successfully
 *                 user:
 *                   id: e4f5a6b7-c8d9-0123-efab-234567890123
 *                   email: rahul@example.com
 *                   role: CUSTOMER
 *                 profile:
 *                   id: f5a6b7c8-d9e0-1234-fabc-345678901234
 *                   fullName: Rahul Sharma
 *                   location: Pune
 *       400:
 *         description: Invalid body
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Missing, invalid or expired token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: User no longer exists
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.patch("/me", authenticate, authController.updateMe);
router.delete("/me", authenticate, authController.deleteMe);

export default router;
