import { prisma } from "../lib/prisma";
import { createZoomMeeting, deleteZoomMeeting, ZoomApiError } from "../lib/zoom";
import { ApiError } from "../utils/apiError";
import {
  MEETING_DISPLAY_EXPIRED,
  MEETING_STATUS,
  OPEN_MEETING_STATUSES,
  type MeetingStatusValue,
} from "../utils/meetingStatus";
import * as chatService from "./chat.service";
import * as notificationService from "./notification.service";

/** Requests must start at least this far in the future. */
const MIN_LEAD_MS = 5 * 60_000;
/** And at most this far ahead. */
const MAX_AHEAD_MS = 60 * 86_400_000;
/** Open (unanswered) requests allowed per conversation. */
const MAX_PENDING_PER_CONVERSATION = 3;
/** Longest call — used to find candidates that might overlap a new slot. */
const MAX_DURATION_MS = 60 * 60_000;
/** Both people get a push this long before a confirmed call. */
export const REMINDER_LEAD_MS = 10 * 60_000;

const meetingInclude = {
  conversation: {
    select: {
      id: true,
      customerUserId: true,
      artistUserId: true,
      artistProfile: { select: { stageName: true } },
      customer: { select: { customerProfile: { select: { fullName: true } } } },
    },
  },
} as const;

type MeetingRow = {
  id: string;
  conversationId: string;
  requestedById: string;
  eventAt: Date;
  durationMinutes: number;
  status: MeetingStatusValue;
  recordingConsent: boolean;
  zoomMeetingId: string | null;
  joinUrl: string | null;
  passcode: string | null;
  setupError: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  conversation: {
    id: string;
    customerUserId: string;
    artistUserId: string;
    artistProfile: { stageName: string | null };
    customer: { customerProfile: { fullName: string } | null };
  };
};

// ─── Names & formatting ─────────────────────────────────────────────────────

function artistName(c: MeetingRow["conversation"]) {
  return c.artistProfile.stageName?.trim() || "Artist";
}

function patronName(c: MeetingRow["conversation"]) {
  const full = c.customer.customerProfile?.fullName?.trim() || "";
  return full.split(/\s+/).filter(Boolean)[0] || "Patron";
}

/** The other person's name, from the viewer's side. */
function otherName(c: MeetingRow["conversation"], viewerUserId: string) {
  return viewerUserId === c.artistUserId ? patronName(c) : artistName(c);
}

function otherUserId(c: { customerUserId: string; artistUserId: string }, userId: string) {
  return userId === c.artistUserId ? c.customerUserId : c.artistUserId;
}

function istLabel(date: Date) {
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date)} IST`;
}

function endMs(m: { eventAt: Date; durationMinutes: number }) {
  return m.eventAt.getTime() + m.durationMinutes * 60_000;
}

/** Status as the user should see it: past calls aren't left "confirmed" or "pending" forever. */
function displayStatus(m: MeetingRow, now: number): string {
  if (m.status === MEETING_STATUS.SCHEDULED && endMs(m) < now) return MEETING_STATUS.COMPLETED;
  if (
    (m.status === MEETING_STATUS.PENDING || m.status === MEETING_STATUS.SETUP_FAILED) &&
    m.eventAt.getTime() <= now
  ) {
    return MEETING_DISPLAY_EXPIRED;
  }
  return m.status;
}

export function toMeetingDto(m: MeetingRow, viewerUserId: string, now = Date.now()) {
  const status = displayStatus(m, now);
  const isRequester = m.requestedById === viewerUserId;
  const open =
    status === MEETING_STATUS.PENDING ||
    status === MEETING_STATUS.SCHEDULED ||
    status === MEETING_STATUS.SETUP_FAILED;
  return {
    id: m.id,
    conversation_id: m.conversationId,
    participant_name: otherName(m.conversation, viewerUserId),
    requested_by_id: m.requestedById,
    requested_by_me: isRequester,
    event_at: m.eventAt.toISOString(),
    duration_minutes: m.durationMinutes,
    status,
    recording_consent: m.recordingConsent,
    // Join details only once the Zoom meeting exists (participants only — this DTO is never public).
    join_url: status === MEETING_STATUS.SCHEDULED ? m.joinUrl : null,
    passcode: status === MEETING_STATUS.SCHEDULED ? m.passcode : null,
    recording_url: null as string | null,
    /** The person who didn't request it accepts/declines (or retries a failed Zoom setup). */
    can_decide:
      !isRequester &&
      (status === MEETING_STATUS.PENDING || status === MEETING_STATUS.SETUP_FAILED),
    can_cancel: open && m.eventAt.getTime() > now,
    created_at: m.createdAt.toISOString(),
    updated_at: m.updatedAt.toISOString(),
  };
}

export type MeetingDto = ReturnType<typeof toMeetingDto>;

// ─── Helpers ────────────────────────────────────────────────────────────────

async function findMeeting(id: string): Promise<MeetingRow | null> {
  return (await prisma.meeting.findUnique({
    where: { id },
    include: meetingInclude,
  })) as MeetingRow | null;
}

async function requireParticipantMeeting(id: string, userId: string): Promise<MeetingRow> {
  const meeting = await findMeeting(id);
  const c = meeting?.conversation;
  if (!meeting || !c || (c.customerUserId !== userId && c.artistUserId !== userId)) {
    throw new ApiError(404, "Call not found");
  }
  return meeting;
}

/** Throws 409 if either participant already has an open call overlapping this slot. */
async function assertNoOverlap(input: {
  userIds: string[];
  start: Date;
  durationMinutes: number;
  excludeMeetingId?: string;
  statuses: MeetingStatusValue[];
}) {
  const startMs = input.start.getTime();
  const end = startMs + input.durationMinutes * 60_000;
  const candidates = await prisma.meeting.findMany({
    where: {
      status: { in: input.statuses },
      ...(input.excludeMeetingId ? { id: { not: input.excludeMeetingId } } : {}),
      eventAt: { gt: new Date(startMs - MAX_DURATION_MS), lt: new Date(end) },
      conversation: {
        OR: [
          { customerUserId: { in: input.userIds } },
          { artistUserId: { in: input.userIds } },
        ],
      },
    },
    select: { eventAt: true, durationMinutes: true },
  });

  const clash = candidates.some((m) => m.eventAt.getTime() < end && endMs(m) > startMs);
  if (clash) {
    throw new ApiError(
      409,
      "One of you already has a call around this time. Please pick another time.",
      "MEETING_TIME_CLASH",
    );
  }
}

function notify(input: {
  userId: string;
  conversationId: string;
  title: string;
  body: string;
  receiverIsArtist: boolean;
  /** Where a tap goes; defaults to the chat. */
  path?: string;
  /** Own notification slot, so a later chat push doesn't replace it. */
  tag?: string;
  ttlSeconds?: number;
}) {
  const path = input.path ?? `/conversations/${input.conversationId}`;
  void notificationService.notifyUser({
    userId: input.userId,
    kind: "meeting",
    title: input.title,
    body: input.body,
    conversationId: input.conversationId,
    ttlSeconds: input.ttlSeconds,
    data: {
      ...(input.tag ? { tag: input.tag } : {}),
      audience: input.receiverIsArtist ? "artist" : "customer",
      conversationId: input.conversationId,
      url: path,
      path,
      type: "meeting",
    },
  });
}

// ─── Actions ────────────────────────────────────────────────────────────────

/** Either participant requests a call; the other one is asked to accept. */
export async function requestMeeting(input: {
  conversationId: string;
  userId: string;
  eventAt: Date;
  durationMinutes: number;
  recordingConsent: boolean;
}): Promise<MeetingDto> {
  const conversation = await chatService.getConversationForParticipant(
    input.conversationId,
    input.userId,
  );
  if (!conversation) throw new ApiError(404, "Conversation not found");

  const now = Date.now();
  const start = input.eventAt.getTime();
  if (start < now + MIN_LEAD_MS) {
    throw new ApiError(400, "Please choose a time at least 5 minutes from now.", "MEETING_TOO_SOON");
  }
  if (start > now + MAX_AHEAD_MS) {
    throw new ApiError(400, "You can schedule a call up to 60 days ahead.", "MEETING_TOO_FAR");
  }

  const pendingCount = await prisma.meeting.count({
    where: {
      conversationId: input.conversationId,
      status: MEETING_STATUS.PENDING,
      eventAt: { gt: new Date(now) },
    },
  });
  if (pendingCount >= MAX_PENDING_PER_CONVERSATION) {
    throw new ApiError(
      409,
      "There are already 3 call requests waiting for a reply in this chat. Please wait for an answer or cancel one.",
      "MEETING_TOO_MANY_PENDING",
    );
  }

  await assertNoOverlap({
    userIds: [conversation.customerUserId, conversation.artistUserId],
    start: input.eventAt,
    durationMinutes: input.durationMinutes,
    statuses: OPEN_MEETING_STATUSES,
  });

  const created = (await prisma.meeting.create({
    data: {
      conversationId: input.conversationId,
      requestedById: input.userId,
      eventAt: input.eventAt,
      durationMinutes: input.durationMinutes,
      recordingConsent: input.recordingConsent,
    },
    include: meetingInclude,
  })) as MeetingRow;

  const receiverId = otherUserId(conversation, input.userId);
  notify({
    userId: receiverId,
    conversationId: input.conversationId,
    receiverIsArtist: receiverId === conversation.artistUserId,
    title: "New call request",
    body: `${otherName(created.conversation, receiverId)} wants a ${input.durationMinutes}-min Zoom call on ${istLabel(input.eventAt)}`,
  });

  return toMeetingDto(created, input.userId);
}

/** The non-requester accepts (creates the Zoom meeting) or declines. Accept also retries a failed setup. */
export async function decideMeeting(input: {
  meetingId: string;
  userId: string;
  accept: boolean;
}): Promise<MeetingDto> {
  const meeting = await requireParticipantMeeting(input.meetingId, input.userId);
  const c = meeting.conversation;

  if (meeting.requestedById === input.userId) {
    throw new ApiError(
      403,
      `Only ${otherName(c, input.userId)} can accept or decline this call.`,
      "MEETING_NOT_DECIDER",
    );
  }
  if (meeting.status !== MEETING_STATUS.PENDING && meeting.status !== MEETING_STATUS.SETUP_FAILED) {
    throw new ApiError(409, "This call has already been answered.", "MEETING_ALREADY_DECIDED");
  }
  if (meeting.eventAt.getTime() <= Date.now()) {
    throw new ApiError(
      409,
      "This call time has already passed. Please ask for a new time.",
      "MEETING_EXPIRED",
    );
  }

  const requesterIsArtist = meeting.requestedById === c.artistUserId;

  if (!input.accept) {
    const declined = (await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: MEETING_STATUS.DECLINED, decidedAt: new Date() },
      include: meetingInclude,
    })) as MeetingRow;
    notify({
      userId: meeting.requestedById,
      conversationId: meeting.conversationId,
      receiverIsArtist: requesterIsArtist,
      title: "Call declined",
      body: `${otherName(c, meeting.requestedById)} can't make ${istLabel(meeting.eventAt)}. Try another time.`,
    });
    return toMeetingDto(declined, input.userId);
  }

  await assertNoOverlap({
    userIds: [c.customerUserId, c.artistUserId],
    start: meeting.eventAt,
    durationMinutes: meeting.durationMinutes,
    excludeMeetingId: meeting.id,
    statuses: [MEETING_STATUS.SCHEDULED],
  });

  let zoom: Awaited<ReturnType<typeof createZoomMeeting>>;
  try {
    zoom = await createZoomMeeting({
      topic: `Kalzo call: ${artistName(c)} & ${patronName(c)}`,
      startTime: meeting.eventAt,
      durationMinutes: meeting.durationMinutes,
      agenda: "Video consultation on Kalzo. Keep bookings and payments on Kalzo.",
    });
  } catch (err) {
    if (err instanceof ApiError) throw err; // e.g. Zoom not configured (503)
    const detail = err instanceof ZoomApiError ? `${err.status} ${err.message}` : String(err);
    console.error("[zoom] create meeting failed:", detail);
    await prisma.meeting.update({
      where: { id: meeting.id },
      data: { status: MEETING_STATUS.SETUP_FAILED, setupError: detail.slice(0, 500), decidedAt: new Date() },
    });
    throw new ApiError(
      502,
      "We couldn't create the Zoom meeting right now. Please try accepting again in a minute.",
      "ZOOM_SETUP_FAILED",
    );
  }

  const scheduled = (await prisma.meeting.update({
    where: { id: meeting.id },
    data: {
      status: MEETING_STATUS.SCHEDULED,
      zoomMeetingId: zoom.id,
      joinUrl: zoom.joinUrl,
      passcode: zoom.passcode,
      setupError: null,
      decidedAt: new Date(),
      // Accepted at the last minute: "Call confirmed" is reminder enough.
      reminderSentAt:
        meeting.eventAt.getTime() - Date.now() <= REMINDER_LEAD_MS ? new Date() : null,
    },
    include: meetingInclude,
  })) as MeetingRow;

  notify({
    userId: meeting.requestedById,
    conversationId: meeting.conversationId,
    receiverIsArtist: requesterIsArtist,
    title: "Call confirmed",
    body: `Your Zoom call with ${otherName(c, meeting.requestedById)} is on ${istLabel(meeting.eventAt)}. The join link is in your chat.`,
  });

  return toMeetingDto(scheduled, input.userId);
}

/** Either participant cancels an open call before it starts. */
export async function cancelMeeting(input: { meetingId: string; userId: string }): Promise<MeetingDto> {
  const meeting = await requireParticipantMeeting(input.meetingId, input.userId);
  const c = meeting.conversation;

  if (!OPEN_MEETING_STATUSES.includes(meeting.status)) {
    throw new ApiError(409, "This call can no longer be cancelled.", "MEETING_NOT_CANCELLABLE");
  }
  if (meeting.eventAt.getTime() <= Date.now()) {
    throw new ApiError(409, "This call has already started.", "MEETING_STARTED");
  }

  if (meeting.zoomMeetingId) {
    try {
      await deleteZoomMeeting(meeting.zoomMeetingId);
    } catch (err) {
      // The call is still cancelled on Kalzo; a stray Zoom meeting just expires unused.
      console.error("[zoom] delete meeting failed:", err);
    }
  }

  const cancelled = (await prisma.meeting.update({
    where: { id: meeting.id },
    data: { status: MEETING_STATUS.CANCELLED },
    include: meetingInclude,
  })) as MeetingRow;

  const receiverId = otherUserId(c, input.userId);
  notify({
    userId: receiverId,
    conversationId: meeting.conversationId,
    receiverIsArtist: receiverId === c.artistUserId,
    title: "Call cancelled",
    body: `${otherName(c, receiverId)} cancelled the call on ${istLabel(meeting.eventAt)}.`,
  });

  return toMeetingDto(cancelled, input.userId);
}

// ─── Reads ──────────────────────────────────────────────────────────────────

/**
 * Calls across all of the user's conversations (Scheduled Calls tab).
 * upcoming = not yet ended (soonest first) · past = ended (latest first).
 */
export async function listForUser(
  userId: string,
  opts: { limit: number; offset: number; scope: "upcoming" | "past" },
) {
  const now = new Date();
  // A call is "upcoming" until its longest possible end; exact end is applied in displayStatus.
  const cutoff = new Date(now.getTime() - MAX_DURATION_MS);
  const where = {
    conversation: { OR: [{ customerUserId: userId }, { artistUserId: userId }] },
    eventAt: opts.scope === "upcoming" ? { gte: cutoff } : { lt: cutoff },
  };

  const [rows, totalCount] = await Promise.all([
    prisma.meeting.findMany({
      where,
      include: meetingInclude,
      orderBy: { eventAt: opts.scope === "upcoming" ? "asc" : "desc" },
      take: opts.limit,
      skip: opts.offset,
    }),
    prisma.meeting.count({ where }),
  ]);

  return {
    meetings: (rows as MeetingRow[]).map((m) => toMeetingDto(m, userId, now.getTime())),
    totalCount,
  };
}

/** All calls in one conversation (chat room side panel), newest first. */
export async function listForConversation(conversationId: string, viewerUserId: string) {
  const rows = (await prisma.meeting.findMany({
    where: { conversationId },
    include: meetingInclude,
    orderBy: { eventAt: "desc" },
    take: 50,
  })) as MeetingRow[];
  const now = Date.now();
  return rows.map((m) => toMeetingDto(m, viewerUserId, now));
}

/** conversationId → ISO time of its next open call (conversation list "Scheduled call" line). */
export async function nextMeetingByConversation(conversationIds: string[]) {
  const result = new Map<string, string>();
  if (!conversationIds.length) return result;

  const rows = await prisma.meeting.findMany({
    where: {
      conversationId: { in: conversationIds },
      status: { in: [MEETING_STATUS.PENDING, MEETING_STATUS.SCHEDULED] },
      eventAt: { gte: new Date() },
    },
    orderBy: { eventAt: "asc" },
    select: { conversationId: true, eventAt: true },
  });
  for (const r of rows) {
    if (!result.has(r.conversationId)) result.set(r.conversationId, r.eventAt.toISOString());
  }
  return result;
}

/**
 * Zoom webhook: meeting.ended fires whenever the last person leaves. Before the booked end
 * that may just be a dropped connection, so the call stays confirmed and both can rejoin;
 * completeFinishedMeetings closes it once the booked time is over.
 */
export async function markEndedByZoomId(
  zoomMeetingId: string,
): Promise<"completed" | "kept_open" | "not_found"> {
  const meeting = await prisma.meeting.findUnique({
    where: { zoomMeetingId },
    select: { id: true, status: true, eventAt: true, durationMinutes: true },
  });
  if (!meeting || meeting.status !== MEETING_STATUS.SCHEDULED) return "not_found";
  if (Date.now() < endMs(meeting)) return "kept_open";

  const result = await prisma.meeting.updateMany({
    where: { id: meeting.id, status: MEETING_STATUS.SCHEDULED },
    data: { status: MEETING_STATUS.COMPLETED },
  });
  return result.count ? "completed" : "not_found";
}

// ─── Finished calls ─────────────────────────────────────────────────────────

/** Save confirmed calls whose booked time is over as completed, with or without a Zoom event. */
export async function completeFinishedMeetings(): Promise<number> {
  return prisma.$executeRaw`
    UPDATE "meetings"
    SET "status" = 'completed', "updated_at" = now()
    WHERE "status" = 'scheduled'
      AND "event_at" + "duration_minutes" * interval '1 minute' <= now()`;
}

/** Booked end of the confirmed call that finishes first. */
export async function nextMeetingEndAt(): Promise<Date | null> {
  const rows = await prisma.$queryRaw<{ end_at: Date | null }[]>`
    SELECT min("event_at" + "duration_minutes" * interval '1 minute') AS "end_at"
    FROM "meetings"
    WHERE "status" = 'scheduled'`;
  return rows[0]?.end_at ?? null;
}

// ─── Reminders ──────────────────────────────────────────────────────────────

/** Start time of the next confirmed call that still needs its reminder. */
export async function nextReminderEventAt(): Promise<Date | null> {
  const next = await prisma.meeting.findFirst({
    where: {
      status: MEETING_STATUS.SCHEDULED,
      reminderSentAt: null,
      eventAt: { gt: new Date() },
    },
    orderBy: { eventAt: "asc" },
    select: { eventAt: true },
  });
  return next?.eventAt ?? null;
}

/** Push "starts in 10 minutes" to both people for every confirmed call that is due. */
export async function sendDueReminders(): Promise<void> {
  const now = Date.now();
  const due = (await prisma.meeting.findMany({
    where: {
      status: MEETING_STATUS.SCHEDULED,
      reminderSentAt: null,
      eventAt: { gt: new Date(now), lte: new Date(now + REMINDER_LEAD_MS) },
    },
    include: meetingInclude,
  })) as MeetingRow[];

  for (const m of due) {
    // Claim it first: a second server, or a cancel in between, must not cause a wrong push.
    const claimed = await prisma.meeting.updateMany({
      where: { id: m.id, status: MEETING_STATUS.SCHEDULED, reminderSentAt: null },
      data: { reminderSentAt: new Date() },
    });
    if (!claimed.count) continue;

    const minutes = Math.max(1, Math.round((m.eventAt.getTime() - Date.now()) / 60_000));
    const c = m.conversation;
    for (const userId of [c.customerUserId, c.artistUserId]) {
      notify({
        userId,
        conversationId: m.conversationId,
        receiverIsArtist: userId === c.artistUserId,
        title: `Your call starts in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
        body: `Zoom call with ${otherName(c, userId)} at ${istLabel(m.eventAt)}. Tap to join.`,
        path: `/conversations/${m.conversationId}?calls=1`,
        tag: `kalzo-call-${m.id}`,
        // "Starts in 10 minutes" is wrong if it arrives after the call has begun.
        ttlSeconds: Math.max(0, Math.floor((m.eventAt.getTime() - Date.now()) / 1000)),
      });
    }
  }
}
