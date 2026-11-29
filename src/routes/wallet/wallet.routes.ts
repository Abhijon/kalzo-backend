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

/** GET /artist/wallet — balance summary */
router.get("/artist/wallet", ...artistOnly, walletController.getMyWallet);

/** GET /artist/wallet/earnings — one row per booking */
router.get("/artist/wallet/earnings", ...artistOnly, walletController.listMyEarnings);

/** GET /artist/wallet/withdrawals */
router.get(
  "/artist/wallet/withdrawals",
  ...artistOnly,
  walletController.listMyWithdrawals,
);

/** POST /artist/wallet/withdrawals */
router.post(
  "/artist/wallet/withdrawals",
  ...artistOnly,
  walletController.createMyWithdrawal,
);

/** GET /admin/wallet/stats */
router.get("/admin/wallet/stats", ...adminOrArtist, walletController.adminWalletStats);

/** GET /admin/wallet/earnings */
router.get(
  "/admin/wallet/earnings",
  ...adminOrArtist,
  walletController.adminListEarnings,
);

/** GET /admin/wallet/withdrawals */
router.get(
  "/admin/wallet/withdrawals",
  ...adminOrArtist,
  walletController.adminListWithdrawals,
);

/** PATCH /admin/wallet/withdrawals/:id */
router.patch(
  "/admin/wallet/withdrawals/:id",
  ...adminOrArtist,
  validateParams(uuidParam),
  walletController.adminUpdateWithdrawal,
);

export default router;
