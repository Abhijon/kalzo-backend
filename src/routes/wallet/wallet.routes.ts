import type { NextFunction, Request, Response } from "express";
import { Router } from "express";
import type { ZodType } from "zod";
import { z } from "zod";
import * as walletController from "../../controllers/wallet.controller";
import { authenticate, authorize } from "../../middleware/common.middleware";
import { ApiError } from "../../utils/apiError";
import { ROLES } from "../../utils/roles";

const router = Router();
const artistOnly = [authenticate, authorize(ROLES.ARTIST)] as const;
const adminOrArtist = [authenticate, authorize(ROLES.ADMIN, ROLES.ARTIST)] as const;

const uuidParam = z.object({ id: z.uuid("Must be a valid UUID") });

function validateParams(schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      const issue = result.error.issues[0];
      throw new ApiError(400, issue?.message ?? "Invalid path params");
    }
    Object.assign(req.params, result.data);
    next();
  };
}

/**
 * @swagger
 * /artist/wallet:
 *   get:
 *     tags: [Wallet]
 *     summary: Artist — wallet balance summary
 *     description: |
 *       Returns available, total earned, pending withdrawal lock, and total withdrawn amounts.
 *       25% of booking earnings credit on accept; 75% on closing OTP.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Wallet summary
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     wallet: { $ref: '#/components/schemas/WalletSummary' }
 *             example:
 *               success: true
 *               data:
 *                 wallet:
 *                   availableInr: 18750
 *                   totalEarnedInr: 25000
 *                   totalWithdrawnInr: 0
 *                   pendingWithdrawInr: 0
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Artist profile not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/artist/wallet", ...artistOnly, walletController.getMyWallet);

/**
 * @swagger
 * /artist/wallet/earnings:
 *   get:
 *     tags: [Wallet]
 *     summary: Artist — wallet earnings history (one row per booking)
 *     description: |
 *       Aggregated advance (25%) + remaining (75%) under a single booking entry.
 *       Does not create separate history rows for advance vs balance.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *     responses:
 *       200:
 *         description: Paginated earnings list
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 earnings:
 *                   - id: earn-uuid-1
 *                     bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                     artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     customerUserId: e4f5a6b7-c8d9-0123-efab-234567890123
 *                     customerName: Rahul Sharma
 *                     eventDate: "2026-11-24"
 *                     bookingAmountInr: 25000
 *                     advanceInr: 6250
 *                     balanceInr: 18750
 *                     creditedInr: 25000
 *                     paymentStatus: completed
 *                 totalCount: 1
 *                 page: 1
 *                 limit: 50
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/artist/wallet/earnings", ...artistOnly, walletController.listMyEarnings);

/**
 * @swagger
 * /artist/wallet/withdrawals:
 *   get:
 *     tags: [Wallet]
 *     summary: Artist — list own withdrawal requests
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *     responses:
 *       200:
 *         description: Paginated withdrawal requests
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 requests:
 *                   - id: wd-uuid-1
 *                     artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     amountInr: 5000
 *                     status: pending
 *                     adminRemark: null
 *                     createdAt: "2026-11-26T08:00:00.000Z"
 *                 totalCount: 1
 *                 page: 1
 *                 limit: 50
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get(
  "/artist/wallet/withdrawals",
  ...artistOnly,
  walletController.listMyWithdrawals,
);

/**
 * @swagger
 * /artist/wallet/withdrawals:
 *   post:
 *     tags: [Wallet]
 *     summary: Artist — request a wallet withdrawal
 *     description: |
 *       Locks the amount from available balance into pending.
 *       Cannot request more than available balance. Admin pays manually.
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [amountInr]
 *             properties:
 *               amountInr:
 *                 type: integer
 *                 minimum: 1
 *                 example: 2000
 *           example:
 *             amountInr: 2000
 *     responses:
 *       201:
 *         description: Withdrawal request created (status pending)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 request:
 *                   id: wd-uuid-2
 *                   artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   amountInr: 2000
 *                   status: pending
 *       400:
 *         description: Invalid amount or insufficient balance
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not an artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.post(
  "/artist/wallet/withdrawals",
  ...artistOnly,
  walletController.createMyWithdrawal,
);

/**
 * @swagger
 * /admin/wallet/stats:
 *   get:
 *     tags: [Wallet]
 *     summary: Admin — wallet aggregate stats
 *     description: Artist earnings credited, platform fees collected, and withdrawal totals by status.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Wallet stats
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 stats:
 *                   totalArtistEarningsInr: 1250000
 *                   totalPlatformFeesInr: 25000
 *                   pendingWithdrawalsInr: 15000
 *                   paidWithdrawalsInr: 80000
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not admin/artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get("/admin/wallet/stats", ...adminOrArtist, walletController.adminWalletStats);

/**
 * @swagger
 * /admin/wallet/earnings:
 *   get:
 *     tags: [Wallet]
 *     summary: Admin — booking-wise wallet earnings history
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *     responses:
 *       200:
 *         description: Paginated earnings across artists
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 earnings:
 *                   - id: earn-uuid-1
 *                     bookingId: a1b2c3d4-e5f6-4789-a012-3456789abcde
 *                     artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     artistName: DJ Nova
 *                     creditedInr: 25000
 *                     paymentStatus: completed
 *                 totalCount: 120
 *                 page: 1
 *                 limit: 50
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not admin/artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get(
  "/admin/wallet/earnings",
  ...adminOrArtist,
  walletController.adminListEarnings,
);

/**
 * @swagger
 * /admin/wallet/withdrawals:
 *   get:
 *     tags: [Wallet]
 *     summary: Admin — list artist withdrawal requests
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: status
 *         required: false
 *         schema:
 *           type: string
 *           enum: [pending, approved, rejected, paid]
 *       - in: query
 *         name: page
 *         schema: { type: integer, minimum: 1, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 50 }
 *     responses:
 *       200:
 *         description: Paginated withdrawal requests (includes bank details)
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 requests:
 *                   - id: wd-uuid-1
 *                     artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                     artistName: DJ Nova
 *                     amountInr: 5000
 *                     status: pending
 *                     bank:
 *                       holder: Amit Kumar
 *                       bankName: HDFC Bank
 *                       accountNumber: "****5678"
 *                       ifsc: HDFC0001234
 *                 totalCount: 3
 *                 page: 1
 *                 limit: 50
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not admin/artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.get(
  "/admin/wallet/withdrawals",
  ...adminOrArtist,
  walletController.adminListWithdrawals,
);

/**
 * @swagger
 * /admin/wallet/withdrawals/{id}:
 *   patch:
 *     tags: [Wallet]
 *     summary: Admin — approve, reject, or mark a withdrawal as paid
 *     description: |
 *       - approved: pending → approved (manual payout queue)
 *       - rejected: returns amount to artist available balance (remark required)
 *       - paid: marks manual bank transfer done; can be from pending or approved
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: WalletWithdrawRequest.id UUID
 *         schema: { type: string, format: uuid, example: wd-uuid-1 }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [approved, rejected, paid]
 *               adminRemark:
 *                 type: string
 *                 maxLength: 2000
 *                 description: Required when status is rejected
 *               remark:
 *                 type: string
 *                 maxLength: 2000
 *                 description: Alias for adminRemark
 *           example:
 *             status: paid
 *     responses:
 *       200:
 *         description: Updated withdrawal request
 *         content:
 *           application/json:
 *             example:
 *               success: true
 *               data:
 *                 request:
 *                   id: wd-uuid-1
 *                   artistProfileId: c3d4e5f6-a7b8-9012-cdef-123456789012
 *                   amountInr: 5000
 *                   status: paid
 *                   paidAt: "2026-11-28T12:00:00.000Z"
 *       400:
 *         description: Invalid transition or missing rejection reason
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       401:
 *         description: Missing or invalid token
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       403:
 *         description: Not admin/artist
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 *       404:
 *         description: Request not found
 *         content:
 *           application/json:
 *             schema: { $ref: '#/components/schemas/Error' }
 */
router.patch(
  "/admin/wallet/withdrawals/:id",
  ...adminOrArtist,
  validateParams(uuidParam),
  walletController.adminUpdateWithdrawal,
);

export default router;