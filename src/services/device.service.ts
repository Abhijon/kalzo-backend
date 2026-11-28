import type { DevicePlatform } from "@prisma/client";
import { prisma } from "../lib/prisma";

/** Upsert FCM token for a user. Moves the token if it belonged to another user. */
export async function upsertDeviceToken(input: {
  userId: string;
  token: string;
  platform: DevicePlatform;
}) {
  const token = input.token.trim();
  return prisma.deviceToken.upsert({
    where: { token },
    create: {
      userId: input.userId,
      token,
      platform: input.platform,
    },
    update: {
      userId: input.userId,
      platform: input.platform,
    },
    select: {
      id: true,
      userId: true,
      token: true,
      platform: true,
      updatedAt: true,
    },
  });
}

export async function listTokensForUser(userId: string) {
  return prisma.deviceToken.findMany({
    where: { userId },
    select: { id: true, token: true, platform: true },
  });
}

export async function deleteTokens(tokens: string[]) {
  if (!tokens.length) return;
  await prisma.deviceToken.deleteMany({ where: { token: { in: tokens } } });
}

export async function removeDeviceToken(userId: string, token: string) {
  await prisma.deviceToken.deleteMany({
    where: { userId, token: token.trim() },
  });
}
