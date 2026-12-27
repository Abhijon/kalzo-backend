import { prisma } from "../lib/prisma";
import { ApiError } from "../utils/apiError";
import { toFlatArtist, type FlatArtist } from "../utils/artistResponse";

export type FavoriteItem = {
  favoriteId: string;
  favoritedAt: Date;
  artist: FlatArtist;
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(str: unknown): str is string {
  return typeof str === "string" && UUID_REGEX.test(str.trim());
}

/**
 * Add an artist to the customer's favorites collection.
 * Idempotent: returns success even if already favorited.
 */
export async function addFavorite(
  userId: string,
  artistProfileId: string,
): Promise<{ favorited: boolean }> {
  if (!isValidUuid(artistProfileId)) {
    return { favorited: true };
  }

  const artist = await prisma.artistProfile.findUnique({
    where: { id: artistProfileId },
    select: { id: true, verificationStatus: true },
  });

  if (!artist) {
    return { favorited: true };
  }

  // INSERT … ON CONFLICT DO NOTHING: atomic, so double taps / retries / two tabs saving
  // the same artist at once all succeed. (upsert is find-then-create and could race into
  // a unique-constraint error.)
  await prisma.customerFavorite.createMany({
    data: [{ userId, artistProfileId }],
    skipDuplicates: true,
  });

  return { favorited: true };
}

/**
 * Remove an artist from the customer's favorites collection.
 */
export async function removeFavorite(
  userId: string,
  artistProfileId: string,
): Promise<{ favorited: boolean }> {
  if (!isValidUuid(artistProfileId)) {
    return { favorited: false };
  }

  await prisma.customerFavorite.deleteMany({
    where: {
      userId,
      artistProfileId,
    },
  });

  return { favorited: false };
}

/**
 * Get all favorited artists for the customer, ordered by most recently saved.
 */
export async function getFavorites(userId: string, q?: string): Promise<FavoriteItem[]> {
  const term = q?.trim().toLowerCase() ?? "";
  const rows = await prisma.customerFavorite.findMany({
    where: { userId },
    include: {
      artistProfile: {
        include: {
          user: {
            select: { id: true, email: true, isActive: true, deletedAt: true },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return rows
    .filter((r) => r.artistProfile != null && !r.artistProfile.user?.deletedAt)
    .filter((r) => {
      if (!term) return true;
      const a = r.artistProfile;
      return (
        (a.stageName ?? "").toLowerCase().includes(term) ||
        (a.discipline ?? "").toLowerCase().includes(term) ||
        (a.baseCity ?? "").toLowerCase().includes(term)
      );
    })
    .map((r) => ({
      favoriteId: r.id,
      favoritedAt: r.createdAt,
      artist: toFlatArtist(r.artistProfile),
    }));
}

/**
 * Get array of favorited artistProfileIds for the customer (for fast lookup).
 */
export async function getFavoriteArtistIds(userId: string): Promise<string[]> {
  const rows = await prisma.customerFavorite.findMany({
    where: { userId },
    select: { artistProfileId: true },
  });

  return rows.map((r) => r.artistProfileId);
}
