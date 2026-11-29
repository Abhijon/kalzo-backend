import type { Request, Response } from "express";
import { z } from "zod";
import * as artistService from "../services/artist.service";
import * as walletService from "../services/wallet.service";
import { ApiError } from "../utils/apiError";
import { sendSuccess } from "../utils/response";

const pageSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const withdrawBodySchema = z.object({
  amountInr: z.number().int().min(1).max(10_000_000),
});

const adminStatusSchema = z.object({
  status: z.enum(["approved", "rejected", "paid"]),
  adminRemark: z.string().trim().max(2000).optional(),
  remark: z.string().trim().max(2000).optional(),
});

async function requireArtistProfile(userId: string) {
  const profile = await artistService.findProfileByUserId(userId);
  if (!profile) throw new ApiError(404, "Artist profile not found");
  return profile;
}

/** GET /artist/wallet */
export async function getMyWallet(req: Request, res: Response) {
  const profile = await requireArtistProfile(req.user!.id);
  const summary = await walletService.getArtistWalletSummary(profile.id);
  sendSuccess(res, { wallet: summary });
}

/** GET /artist/wallet/earnings */
export async function listMyEarnings(req: Request, res: Response) {
  const profile = await requireArtistProfile(req.user!.id);
  const q = pageSchema.parse(req.query);
  const result = await walletService.listArtistEarnings(profile.id, q);
  sendSuccess(res, {
    earnings: result.earnings.map(walletService.toEarningDto),
    totalCount: result.totalCount,
    page: result.page,
    limit: result.limit,
  });
}

/** GET /artist/wallet/withdrawals */
export async function listMyWithdrawals(req: Request, res: Response) {
  const profile = await requireArtistProfile(req.user!.id);
  const q = pageSchema.parse(req.query);
  const result = await walletService.listArtistWithdrawals(profile.id, q);
  sendSuccess(res, {
    requests: result.requests.map(walletService.toWithdrawDto),
    totalCount: result.totalCount,
    page: result.page,
    limit: result.limit,
  });
}

/** POST /artist/wallet/withdrawals */
export async function createMyWithdrawal(req: Request, res: Response) {
  const profile = await requireArtistProfile(req.user!.id);
  const parsed = withdrawBodySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid amount");
  }
  const request = await walletService.createWithdrawRequest({
    artistProfileId: profile.id,
    amountInr: parsed.data.amountInr,
  });
  sendSuccess(res, { request: walletService.toWithdrawDto(request) }, 201);
}

/** GET /admin/wallet/stats */
export async function adminWalletStats(_req: Request, res: Response) {
  const stats = await walletService.getAdminWalletStats();
  sendSuccess(res, { stats });
}

/** GET /admin/wallet/earnings */
export async function adminListEarnings(req: Request, res: Response) {
  const q = pageSchema.parse(req.query);
  const result = await walletService.listAdminEarnings(q);
  sendSuccess(res, {
    earnings: result.earnings.map(walletService.toEarningDto),
    totalCount: result.totalCount,
    page: result.page,
    limit: result.limit,
  });
}

/** GET /admin/wallet/withdrawals */
export async function adminListWithdrawals(req: Request, res: Response) {
  const q = pageSchema.extend({
    status: z.enum(["pending", "approved", "rejected", "paid"]).optional(),
  }).parse(req.query);
  const result = await walletService.listAdminWithdrawals(q);
  sendSuccess(res, {
    requests: result.requests.map(walletService.toWithdrawDto),
    totalCount: result.totalCount,
    page: result.page,
    limit: result.limit,
  });
}

/** PATCH /admin/wallet/withdrawals/:id */
export async function adminUpdateWithdrawal(req: Request, res: Response) {
  const parsed = adminStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid status update");
  }
  const remark = parsed.data.adminRemark ?? parsed.data.remark;
  const request = await walletService.updateWithdrawStatus({
    requestId: String(req.params.id),
    status: parsed.data.status,
    adminRemark: remark,
    adminUserId: req.user!.id,
  });
  sendSuccess(res, { request: walletService.toWithdrawDto(request) });
}
