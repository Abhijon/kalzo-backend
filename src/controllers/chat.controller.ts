import type { Request, Response } from "express";
import * as chatService from "../services/chat.service";
import * as mediaService from "../services/media.service";
import * as meetingService from "../services/meeting.service";
import * as notificationService from "../services/notification.service";
import {
  broadcastChatMessage,
  broadcastChatSeen,
  isUserInConversationRoom,
} from "../lib/chatWs";
import { ApiError } from "../utils/apiError";
import { isAllowedUploadContentType, normalizeContentType } from "../utils/upload";
import { offPlatformContact } from "../utils/chatFilter";
import { paginationMeta, parsePagination } from "../utils/pagination";
import { sendSuccess } from "../utils/response";
import { ROLES } from "../utils/roles";

function toConversationDto(
  c: Awaited<ReturnType<typeof chatService.openOrGetConversation>>,
  viewerUserId: string,
  nextMeeting: string | null = null,
) {
  const latest = c.messages[0] ?? null;
  const artistName = c.artistProfile.stageName?.trim() || "Artist";
  const artistPhotoUrl = c.artistProfile.photoPath
    ? mediaService.publicUrl(c.artistProfile.photoPath)
    : null;
  const patronFullName = c.customer.customerProfile?.fullName?.trim() || "";
  const patronName = patronFullName.split(/\s+/).filter(Boolean)[0] || "Patron";
  const isArtistViewer = viewerUserId === c.artistUserId;
  return {
    id: c.id,
    artist_id: c.artistProfileId,
    artist_profile_id: c.artistProfileId,
    artist_name: artistName,
    artist_photo_url: artistPhotoUrl,
    customer_photo_url: null as string | null,
    artist_owner_id: c.artistUserId,
    customer_user_id: c.customerUserId,
    participant_name: isArtistViewer ? patronName : artistName,
    participant_photo_url: isArtistViewer ? null : artistPhotoUrl,
    latest_message:
      latest?.body ??
      (latest?.imagePath
        ? latest.mediaMime?.startsWith("video/")
          ? "Video"
          : "Photo"
        : null),
    last_message_at: c.lastMessageAt?.toISOString() ?? null,
    unread_count: Number((c as { unreadCount?: number }).unreadCount ?? 0),
    next_meeting: nextMeeting,
    status: "active",
    created_at: c.createdAt.toISOString(),
    updated_at: c.updatedAt.toISOString(),
  };
}

function normalizeMediaItems(
  raw: unknown,
  fallbackPath?: string | null,
  fallbackMime?: string | null,
): Array<{ path: string; mime: string; url: string }> {
  const fromJson = Array.isArray(raw)
    ? raw
        .map((item) => {
          if (!item || typeof item !== "object") return null;
          const path = String((item as { path?: string }).path || "").trim();
          const mime = String((item as { mime?: string }).mime || "").trim();
          if (!path || !mime) return null;
          return { path, mime, url: mediaService.publicUrl(path) };
        })
        .filter((item): item is { path: string; mime: string; url: string } => !!item)
    : [];
  if (fromJson.length) return fromJson;
  if (fallbackPath) {
    return [
      {
        path: fallbackPath,
        mime: fallbackMime || "image/jpeg",
        url: mediaService.publicUrl(fallbackPath),
      },
    ];
  }
  return [];
}

function toMessageDto(m: {
  id: string;
  senderUserId: string;
  body: string | null;
  imagePath?: string | null;
  mediaMime?: string | null;
  mediaItems?: unknown;
  createdAt: Date;
  conversationId?: string;
  seenByPeer?: boolean;
}) {
  const media = normalizeMediaItems(m.mediaItems, m.imagePath, m.mediaMime);
  const first = media[0] ?? null;
  return {
    id: m.id,
    conversation_id: m.conversationId,
    sender_id: m.senderUserId,
    senderUserId: m.senderUserId,
    body: m.body ?? "",
    image_path: first?.path ?? m.imagePath ?? null,
    image_url: first?.url ?? (m.imagePath ? mediaService.publicUrl(m.imagePath) : null),
    media_mime: first?.mime ?? m.mediaMime ?? null,
    media,
    created_at: m.createdAt.toISOString(),
    createdAt: m.createdAt.toISOString(),
    seen_by_peer: Boolean(m.seenByPeer),
  };
}

/** POST /conversations — customer opens/gets chat with verified artist */
export async function openConversation(req: Request, res: Response) {
  const userId = req.user!.id;
  if (req.user!.role !== ROLES.CUSTOMER) {
    throw new ApiError(403, "Only customers can start a chat with an artist");
  }

  const artistId = String(
    req.body.artistId ?? req.body.artist ?? req.body.artistProfileId ?? "",
  ).trim();
  if (!artistId) throw new ApiError(400, "artistId is required");

  const artist = await chatService.findVerifiedArtistProfile(artistId);
  if (!artist) {
    throw new ApiError(404, "Artist not found or not verified yet");
  }
  if (artist.userId === userId) {
    throw new ApiError(400, "You cannot chat with yourself");
  }

  const conversation = await chatService.openOrGetConversation({
    customerUserId: userId,
    artistProfileId: artist.id,
    artistUserId: artist.userId,
  });

  sendSuccess(res, {
    conversation: toConversationDto(conversation, userId),
    id: conversation.id,
  });
}

/** GET /conversations — list for current user */
export async function listConversations(req: Request, res: Response) {
  const userId = req.user!.id;
  const hasPagination = req.query.page != null || req.query.limit != null;
  const q = parsePagination({
    page: req.query.page ?? 1,
    limit: req.query.limit ?? 50,
  });
  const search = String(req.query.q ?? req.query.search ?? "").trim() || undefined;

  const { rows, totalCount } = await chatService.listConversationsForUser(userId, {
    q: search,
    ...(hasPagination ? { limit: q.limit, offset: q.offset } : {}),
  });
  const nextMeetings = await meetingService.nextMeetingByConversation(rows.map((c) => c.id));
  sendSuccess(res, {
    conversations: rows.map((c) =>
      toConversationDto(c, userId, nextMeetings.get(c.id) ?? null),
    ),
    pagination: paginationMeta(totalCount, q),
  });
}

/** GET /conversations/:id — conversation header for a participant */
export async function getConversation(req: Request, res: Response) {
  const userId = req.user!.id;
  const id = String(req.params.id || "").trim();
  const conversation = await chatService.getConversationForParticipant(id, userId);
  if (!conversation) throw new ApiError(404, "Conversation not found");

  const nextMeetings = await meetingService.nextMeetingByConversation([conversation.id]);
  sendSuccess(res, {
    conversation: toConversationDto(conversation, userId, nextMeetings.get(conversation.id) ?? null),
    userId,
  });
}

/** GET /conversations/:id/messages */
export async function listMessages(req: Request, res: Response) {
  const userId = req.user!.id;
  const id = String(req.params.id || "").trim();
  let conversation = await chatService.getConversationForParticipant(id, userId);
  if (!conversation) throw new ApiError(404, "Conversation not found");
  let unreadCount = await chatService.countUnreadForViewer(conversation, userId);

  const limit = Math.min(
    Math.max(Number(req.query.limit ?? 50) || 50, 1),
    100,
  );
  const before = String(req.query.before ?? "").trim() || undefined;
  const q = String(req.query.q ?? req.query.search ?? "").trim() || undefined;
  const { rows, hasMore, nextCursor } = await chatService.listMessages({
    conversationId: id,
    limit,
    before,
    q,
  });

  // Mark room as seen when a participant opens/refreshes messages.
  const seenAt = new Date();
  const updatedSeen = await chatService.markConversationSeen({
    conversationId: id,
    viewerUserId: userId,
    seenAt,
  });
  if (updatedSeen) {
    const latestId = rows[0]?.id;
    if (latestId) {
      broadcastChatSeen({
        conversationId: id,
        userId,
        seenAt: seenAt.toISOString(),
        seenMessageId: latestId,
      });
    }
    // Refresh header fields (incl unread count) after seen update.
    const fresh = await chatService.getConversationForParticipant(id, userId);
    if (fresh) {
      unreadCount = await chatService.countUnreadForViewer(fresh, userId);
      conversation = fresh;
    }
  }

  const peerSeenAt = conversation
    ? chatService.getPeerLastSeenForViewer(conversation, userId)
    : null;

  // Return chronological (oldest → newest) for the UI
  const messages = rows.reverse().map((m) =>
    toMessageDto({
      ...m,
      conversationId: id,
      seenByPeer: m.senderUserId === userId && !!peerSeenAt && m.createdAt <= peerSeenAt,
    }),
  );

  const [meetings, nextMeetings] = await Promise.all([
    meetingService.listForConversation(id, userId),
    meetingService.nextMeetingByConversation([id]),
  ]);

  sendSuccess(res, {
    conversation: toConversationDto(
      { ...conversation, unreadCount } as Awaited<ReturnType<typeof chatService.openOrGetConversation>>,
      userId,
      nextMeetings.get(id) ?? null,
    ),
    messages,
    meetings,
    userId,
    hasMore,
    nextCursor,
  });
}

/** POST /conversations/:id/seen — mark latest visible messages as seen by this participant */
export async function markSeen(req: Request, res: Response) {
  const userId = req.user!.id;
  const id = String(req.params.id || "").trim();
  const conversation = await chatService.getConversationForParticipant(id, userId);
  if (!conversation) throw new ApiError(404, "Conversation not found");

  const seenAt = new Date();
  await chatService.markConversationSeen({
    conversationId: id,
    viewerUserId: userId,
    seenAt,
  });

  const latest = conversation.messages[0]?.id;
  if (latest) {
    broadcastChatSeen({
      conversationId: id,
      userId,
      seenAt: seenAt.toISOString(),
      seenMessageId: latest,
    });
  }

  sendSuccess(res, { ok: true, seen_at: seenAt.toISOString() });
}

/** POST /conversations/:id/messages */
export async function sendMessage(req: Request, res: Response) {
  const userId = req.user!.id;
  const id = String(req.params.id || "").trim();
  const body = String(req.body.body ?? "").trim();
  const rawMedia = Array.isArray(req.body.media) ? req.body.media : null;
  const singlePath = String(req.body.mediaPath ?? req.body.imagePath ?? "").trim() || null;
  const singleMimeRaw = String(req.body.mediaMime ?? "").trim();
  const mediaItems: chatService.ChatMediaItem[] = [];

  if (rawMedia?.length) {
    for (const item of rawMedia.slice(0, 8)) {
      if (!item || typeof item !== "object") continue;
      const path = String(
        (item as { mediaPath?: string; path?: string }).mediaPath ??
          (item as { path?: string }).path ??
          "",
      ).trim();
      const mimeRaw = String(
        (item as { mediaMime?: string; mime?: string }).mediaMime ??
          (item as { mime?: string }).mime ??
          "",
      ).trim();
      const mime = mimeRaw ? normalizeContentType(mimeRaw) : "";
      if (!path || !mime) continue;
      const purpose = mime.startsWith("video/") ? "chatVideo" : "chatImage";
      if (!isAllowedUploadContentType(purpose, mime)) {
        throw new ApiError(400, "Unsupported chat media type");
      }
      mediaItems.push({ path, mime });
    }
  } else if (singlePath) {
    const mime = singleMimeRaw ? normalizeContentType(singleMimeRaw) : "";
    if (!mime) throw new ApiError(400, "mediaMime is required with mediaPath");
    const purpose = mime.startsWith("video/") ? "chatVideo" : "chatImage";
    if (!isAllowedUploadContentType(purpose, mime)) {
      throw new ApiError(400, "Unsupported chat media type");
    }
    mediaItems.push({ path: singlePath, mime });
  }

  if (!body && !mediaItems.length) {
    throw new ApiError(400, "Message body or media is required");
  }
  if (body.length > 2000) throw new ApiError(400, "Message is too long");
  if (body && offPlatformContact(body)) {
    throw new ApiError(
      400,
      "Keep contact details and off-platform payments off Kalzo chat.",
    );
  }

  const conversation = await chatService.getConversationForParticipant(id, userId);
  if (!conversation) throw new ApiError(404, "Conversation not found");

  if (mediaItems.length) {
    await mediaService.assertOwnedMediaKeysExist(
      userId,
      mediaItems.map((m) => m.path),
    );
  }

  const message = await chatService.createMessage({
    conversationId: id,
    senderUserId: userId,
    body: body || null,
    imagePath: mediaItems[0]?.path ?? null,
    mediaMime: mediaItems[0]?.mime ?? null,
    mediaItems,
  });

  const dto = toMessageDto(message);
  const event = {
    id: message.id,
    conversationId: message.conversationId,
    senderUserId: message.senderUserId,
    body: message.body ?? "",
    imagePath: dto.image_path,
    imageUrl: dto.image_url,
    mediaMime: dto.media_mime,
    media: dto.media,
    createdAt: message.createdAt.toISOString(),
  };
  broadcastChatMessage(event);

  const receiverUserId =
    userId === conversation.customerUserId
      ? conversation.artistUserId
      : conversation.customerUserId;
  const receiverIsArtist = receiverUserId === conversation.artistUserId;
  const senderLabel =
    userId === conversation.artistUserId
      ? conversation.artistProfile.stageName?.trim() || "Artist"
      : conversation.customer.customerProfile?.fullName?.trim() || "Patron";

  // Always notify for v1 reliability (also covers background tabs).
  // Skip only if receiver is actively in this WS room (online in chat).
  const pushBody =
    body ||
    (mediaItems.length > 1
      ? `sent ${mediaItems.length} media`
      : mediaItems[0]?.mime.startsWith("video/")
        ? "sent a video"
        : mediaItems.length
          ? "sent a photo"
          : "sent a message");
  if (!isUserInConversationRoom(receiverUserId, id)) {
    const path = `/conversations/${id}`;
    void notificationService.notifyUser({
      userId: receiverUserId,
      kind: "chat",
      title: "New message",
      body: `${senderLabel}: ${pushBody.slice(0, 120)}`,
      conversationId: id,
      data: {
        audience: receiverIsArtist ? "artist" : "customer",
        conversationId: id,
        url: path,
        path,
        type: "chat",
      },
    });
  }

  sendSuccess(res, {
    message: toMessageDto(message),
    ok: true,
  });
}
