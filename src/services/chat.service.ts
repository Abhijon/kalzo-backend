import { prisma } from "../lib/prisma";

const conversationInclude = {
  artistProfile: {
    select: {
      id: true,
      stageName: true,
      userId: true,
      photoPath: true,
    },
  },
  customer: {
    select: {
      id: true,
      customerProfile: { select: { fullName: true } },
    },
  },
  messages: {
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: {
      id: true,
      body: true,
      imagePath: true,
      mediaMime: true,
      mediaItems: true,
      senderUserId: true,
      createdAt: true,
    },
  },
};

function ownLastSeenAt(c: {
  customerUserId: string;
  artistUserId: string;
  customerLastSeenAt: Date | null;
  artistLastSeenAt: Date | null;
}, viewerUserId: string) {
  return viewerUserId === c.artistUserId ? c.artistLastSeenAt : c.customerLastSeenAt;
}

function peerLastSeenAt(c: {
  customerUserId: string;
  artistUserId: string;
  customerLastSeenAt: Date | null;
  artistLastSeenAt: Date | null;
}, viewerUserId: string) {
  return viewerUserId === c.artistUserId ? c.customerLastSeenAt : c.artistLastSeenAt;
}

export async function findVerifiedArtistProfile(artistProfileId: string) {
  return prisma.artistProfile.findFirst({
    where: {
      id: artistProfileId,
      verificationStatus: "verified",
    },
    select: {
      id: true,
      userId: true,
      stageName: true,
      photoPath: true,
    },
  });
}

export async function openOrGetConversation(input: {
  customerUserId: string;
  artistProfileId: string;
  artistUserId: string;
}) {
  return prisma.conversation.upsert({
    where: {
      customerUserId_artistProfileId: {
        customerUserId: input.customerUserId,
        artistProfileId: input.artistProfileId,
      },
    },
    create: {
      customerUserId: input.customerUserId,
      artistProfileId: input.artistProfileId,
      artistUserId: input.artistUserId,
    },
    update: {},
    include: conversationInclude,
  });
}

export async function listConversationsForUser(
  userId: string,
  opts?: { q?: string; limit?: number; offset?: number },
) {
  const term = opts?.q?.trim();
  const where = {
    OR: [{ customerUserId: userId }, { artistUserId: userId }],
    ...(term
      ? {
          AND: [
            {
              OR: [
                {
                  artistProfile: {
                    stageName: { contains: term, mode: "insensitive" as const },
                  },
                },
                {
                  customer: {
                    customerProfile: {
                      fullName: { contains: term, mode: "insensitive" as const },
                    },
                  },
                },
                {
                  messages: {
                    some: {
                      body: { contains: term, mode: "insensitive" as const },
                    },
                  },
                },
              ],
            },
          ],
        }
      : {}),
  };

  const [rows, totalCount] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: [{ lastMessageAt: "desc" }, { updatedAt: "desc" }],
      ...(opts?.limit != null ? { take: opts.limit, skip: opts.offset ?? 0 } : {}),
      include: conversationInclude,
    }),
    prisma.conversation.count({ where }),
  ]);

  const items = await Promise.all(
    rows.map(async (c) => {
      const unreadCount = await countUnreadForViewer(c, userId);
      return { ...c, unreadCount };
    }),
  );
  return { rows: items, totalCount };
}

export async function getConversationForParticipant(
  conversationId: string,
  userId: string,
) {
  return prisma.conversation.findFirst({
    where: {
      id: conversationId,
      OR: [{ customerUserId: userId }, { artistUserId: userId }],
    },
    include: conversationInclude,
  });
}

export async function markConversationSeen(input: {
  conversationId: string;
  viewerUserId: string;
  seenAt: Date;
}) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: input.conversationId },
    select: {
      id: true,
      customerUserId: true,
      artistUserId: true,
    },
  });
  if (!conversation) return null;
  if (input.viewerUserId === conversation.artistUserId) {
    return prisma.conversation.update({
      where: { id: conversation.id },
      data: { artistLastSeenAt: input.seenAt },
      select: {
        id: true,
        customerUserId: true,
        artistUserId: true,
        artistLastSeenAt: true,
        customerLastSeenAt: true,
      },
    });
  }
  return prisma.conversation.update({
    where: { id: conversation.id },
    data: { customerLastSeenAt: input.seenAt },
    select: {
      id: true,
      customerUserId: true,
      artistUserId: true,
      artistLastSeenAt: true,
      customerLastSeenAt: true,
    },
  });
}

export function getPeerLastSeenForViewer(
  c: {
    customerUserId: string;
    artistUserId: string;
    customerLastSeenAt: Date | null;
    artistLastSeenAt: Date | null;
  },
  viewerUserId: string,
) {
  return peerLastSeenAt(c, viewerUserId);
}

export async function countUnreadForViewer(
  c: {
    id: string;
    customerUserId: string;
    artistUserId: string;
    customerLastSeenAt: Date | null;
    artistLastSeenAt: Date | null;
  },
  viewerUserId: string,
) {
  const seenAt = ownLastSeenAt(c, viewerUserId);
  return prisma.chatMessage.count({
    where: {
      conversationId: c.id,
      senderUserId: { not: viewerUserId },
      ...(seenAt ? { createdAt: { gt: seenAt } } : {}),
    },
  });
}

export async function listMessages(input: {
  conversationId: string;
  limit: number;
  before?: string;
  q?: string;
}) {
  const beforeFilter = input.before
    ? await prisma.chatMessage.findFirst({
        where: { id: input.before, conversationId: input.conversationId },
        select: { createdAt: true },
      })
    : null;
  const term = input.q?.trim();

  const rows = await prisma.chatMessage.findMany({
    where: {
      conversationId: input.conversationId,
      ...(beforeFilter
        ? { createdAt: { lt: beforeFilter.createdAt } }
        : {}),
      ...(term ? { body: { contains: term, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: input.limit + 1,
    select: {
      id: true,
      body: true,
      imagePath: true,
      mediaMime: true,
      mediaItems: true,
      senderUserId: true,
      createdAt: true,
    },
  });

  const hasMore = rows.length > input.limit;
  const trimmed = hasMore ? rows.slice(0, input.limit) : rows;
  const nextCursor = hasMore && trimmed.length > 0 ? trimmed[trimmed.length - 1]!.id : null;
  return { rows: trimmed, hasMore, nextCursor };
}

export type ChatMediaItem = { path: string; mime: string };

export async function createMessage(input: {
  conversationId: string;
  senderUserId: string;
  body?: string | null;
  imagePath?: string | null;
  mediaMime?: string | null;
  mediaItems?: ChatMediaItem[] | null;
}) {
  const mediaItems =
    Array.isArray(input.mediaItems) && input.mediaItems.length
      ? input.mediaItems.map((m) => ({
          path: String(m.path || "").trim(),
          mime: String(m.mime || "").trim(),
        })).filter((m) => m.path && m.mime)
      : null;
  const first = mediaItems?.[0];
  const imagePath = (input.imagePath?.trim() || first?.path || null) as string | null;
  const mediaMime = (input.mediaMime?.trim() || first?.mime || null) as string | null;

  const [message] = await prisma.$transaction([
    prisma.chatMessage.create({
      data: {
        conversationId: input.conversationId,
        senderUserId: input.senderUserId,
        body: input.body?.trim() || null,
        imagePath,
        mediaMime,
        mediaItems: mediaItems ?? undefined,
      },
      select: {
        id: true,
        conversationId: true,
        senderUserId: true,
        body: true,
        imagePath: true,
        mediaMime: true,
        mediaItems: true,
        createdAt: true,
      },
    }),
    prisma.conversation.update({
      where: { id: input.conversationId },
      data: { lastMessageAt: new Date() },
    }),
  ]);
  return message;
}
