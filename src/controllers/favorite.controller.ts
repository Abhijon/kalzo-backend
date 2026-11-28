import type { Request, Response } from "express";
import * as favoriteService from "../services/favorite.service";
import { ApiError } from "../utils/apiError";
import { sendSuccess } from "../utils/response";

/**
 * GET /favorites — list all favorited artists for the authenticated customer.
 */
export async function listFavorites(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, "Unauthorized");

  const favorites = await favoriteService.getFavorites(userId);
  sendSuccess(res, { favorites });
}

/**
 * GET /favorites/ids — array of favorited artistProfileIds for quick lookup.
 */
export async function listFavoriteIds(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, "Unauthorized");

  const favoriteArtistIds = await favoriteService.getFavoriteArtistIds(userId);
  sendSuccess(res, { favoriteArtistIds });
}

/**
 * POST /favorites (or POST /favorites/:artistId) — save artist to favorites.
 */
export async function addFavorite(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, "Unauthorized");

  const artistId = String(req.params.artistId ?? req.body.artistId ?? req.body.artistProfileId ?? "").trim();
  if (!artistId) {
    throw new ApiError(400, "artistId is required");
  }

  const result = await favoriteService.addFavorite(userId, artistId);
  sendSuccess(res, {
    favorited: result.favorited,
    artistId,
    message: "Artist added to your saved favorites",
  });
}

/**
 * DELETE /favorites/:artistId — remove artist from favorites.
 */
export async function removeFavorite(req: Request, res: Response) {
  const userId = req.user?.id;
  if (!userId) throw new ApiError(401, "Unauthorized");

  const artistId = String(req.params.artistId ?? req.body?.artistId ?? "").trim();
  if (!artistId) {
    throw new ApiError(400, "artistId is required");
  }

  const result = await favoriteService.removeFavorite(userId, artistId);
  sendSuccess(res, {
    favorited: result.favorited,
    artistId,
    message: "Artist removed from your saved favorites",
  });
}
