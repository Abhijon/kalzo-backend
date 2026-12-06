import { Router } from "express";
import { z } from "zod";
import * as customerController from "../../controllers/customer.controller";
import { validate } from "../../utils/validate";

const router = Router();

const customerSignupSchema = z.object({
  fullName: z.string().trim().min(1, "Full name is required"),
  location: z.string().trim().min(1, "Location is required"),
  customerType: z.string().trim().min(1, "Please select who you are"),
  reasonForBooking: z.string().trim().min(1, "Reason for booking is required"),
  businessName: z.string().trim().max(120).optional(),
  email: z.email(),
  mobileNumber: z.string().regex(/^\d{10}$/, "Mobile number must be 10 digits"),
  photoPath: z.string().trim().max(500).optional(),
  artPhotoPath: z.string().trim().max(500).optional(),
});

/**
 * @swagger
 * /customer-signup:
 *   post:
 *     tags: [Customer]
 *     summary: Create a customer account (no password; verify OTP next)
 *     description: |
 *       **Public** — registers a new **CUSTOMER** account with profile fields collected on the signup form.
 *       No password is stored. Account starts with `isActive: false` until `POST /verify-otp` with `role: CUSTOMER`.
 *       While static OTP is enabled, verify with OTP `406200` (unless your environment overrides `STATIC_OTP`).
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/CustomerSignupRequest' }
 *           example:
 *             email: priya.sharma@example.com
 *             fullName: Priya Sharma
 *             location: Mumbai
 *             customerType: Individual / family
 *             reasonForBooking: Wedding
 *             mobileNumber: "9876543210"
 *     responses:
 *       201:
 *         description: Customer account created; call /verify-otp with the static OTP
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/CustomerSignupResponse' }
 *             example:
 *               success: true
 *               data:
 *                 message: Account created. Verify the OTP to activate it.
 *                 cooldownSeconds: 60
 *                 user:
 *                   id: a1b2c3d4-e5f6-7890-abcd-ef1234567890
 *                   email: priya.sharma@example.com
 *                   role: CUSTOMER
 *                   isActive: false
 *                   createdAt: "2026-02-10T09:00:00.000Z"
 *                   updatedAt: "2026-02-10T09:00:00.000Z"
 *                 profile:
 *                   id: b2c3d4e5-f6a7-8901-bcde-f12345678901
 *                   fullName: Priya Sharma
 *                   location: Mumbai
 *                   customerType: Individual / family
 *                   reasonForBooking: Wedding
 *                   businessName: null
 *                   mobileNumber: "9876543210"
 *       400:
 *         description: Invalid input
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: Mobile number must be 10 digits
 *       409:
 *         description: Email already exists — use login or a different email
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *             example:
 *               success: false
 *               message: An account with this email already exists. Please log in, or use a different email to sign up.
 */
router.post("/customer-signup", validate(customerSignupSchema), customerController.signup);

export default router;
