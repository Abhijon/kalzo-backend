import type { SupportTicketStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../utils/apiError";
import * as supportNotify from "./supportNotify.service";

export const SUPPORT_TICKET_CATEGORIES = [
  "Booking inquiry",
  "Recent booking",
  "Artist acceptance",
  "Arrival or closing code",
  "Payment",
  "Cancellation or refund",
  "Artist payout",
  "Profile and reels",
  "Identity verification",
  "Other help",
] as const;

export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];

const ticketSelect = {
  id: true,
  number: true,
  userId: true,
  bookingId: true,
  category: true,
  subject: true,
  body: true,
  status: true,
  createdAt: true,
  updatedAt: true,
} as const;

const activitySelect = {
  id: true,
  fromStatus: true,
  toStatus: true,
  label: true,
  reason: true,
  actorUserId: true,
  createdAt: true,
} as const;

type TicketRow = {
  id: string;
  number: string;
  userId: string;
  bookingId: string | null;
  category: string;
  subject: string;
  body: string;
  status: SupportTicketStatus;
  createdAt: Date;
  updatedAt: Date;
  user?: { id: string; email: string } | null;
  activities?: Array<{
    id: string;
    fromStatus: SupportTicketStatus | null;
    toStatus: SupportTicketStatus;
    label: string;
    reason: string | null;
    actorUserId: string | null;
    createdAt: Date;
  }>;
};

function toActivityDto(row: {
  id: string;
  fromStatus: SupportTicketStatus | null;
  toStatus: SupportTicketStatus;
  label: string;
  reason: string | null;
  actorUserId: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    fromStatus: row.fromStatus,
    toStatus: row.toStatus,
    label: row.label,
    reason: row.reason,
    actorUserId: row.actorUserId,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toTicketDto(
  row: TicketRow,
  opts?: { includeActivity?: boolean; includeUser?: boolean },
) {
  return {
    id: row.id,
    number: row.number,
    category: row.category,
    subject: row.subject,
    body: row.body,
    status: row.status,
    bookingId: row.bookingId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(opts?.includeUser && row.user
      ? { user: { id: row.user.id, email: row.user.email } }
      : {}),
    ...(opts?.includeActivity && row.activities
      ? { activity: row.activities.map(toActivityDto) }
      : {}),
  };
}

async function nextTicketNumber(): Promise<string> {
  const totalCount = await prisma.supportTicket.count();
  return `KZ-${1000 + totalCount + 1}`;
}

export function assertValidCategory(category: string): SupportTicketCategory {
  const trimmed = category.trim();
  if (!(SUPPORT_TICKET_CATEGORIES as readonly string[]).includes(trimmed)) {
    throw new ApiError(400, "Invalid support ticket category");
  }
  return trimmed as SupportTicketCategory;
}

export async function createTicket(input: {
  userId: string;
  category: string;
  subject: string;
  body: string;
  bookingId?: string | null;
}) {
  const category = assertValidCategory(input.category);
  const subject = input.subject.trim();
  const body = input.body.trim();
  if (!subject) throw new ApiError(400, "Subject is required");
  if (!body) throw new ApiError(400, "Message body is required");

  const number = await nextTicketNumber();

  const ticket = await prisma.$transaction(async (tx) => {
    const created = await tx.supportTicket.create({
      data: {
        number,
        userId: input.userId,
        bookingId: input.bookingId?.trim() || null,
        category,
        subject,
        body,
        status: "pending",
        activities: {
          create: {
            actorUserId: input.userId,
            fromStatus: null,
            toStatus: "pending",
            label: "Note left at the desk",
          },
        },
      },
      select: ticketSelect,
    });
    return created;
  });

  return toTicketDto(ticket);
}

export async function listForUser(
  userId: string,
  opts: { limit: number; offset: number; status?: SupportTicketStatus },
) {
  const where = {
    userId,
    ...(opts.status ? { status: opts.status } : {}),
  };

  const [rows, totalCount] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: ticketSelect,
    }),
    prisma.supportTicket.count({ where }),
  ]);

  return {
    tickets: rows.map((r) => toTicketDto(r)),
    totalCount,
  };
}

export async function getForUser(userId: string, ticketId: string) {
  const ticket = await prisma.supportTicket.findFirst({
    where: { id: ticketId, userId },
    select: {
      ...ticketSelect,
      activities: {
        orderBy: { createdAt: "asc" },
        select: activitySelect,
      },
    },
  });

  if (!ticket) throw new ApiError(404, "Support ticket not found");

  return toTicketDto(ticket, { includeActivity: true });
}

export async function listAdmin(opts: {
  limit: number;
  offset: number;
  status?: SupportTicketStatus;
}) {
  const where = opts.status ? { status: opts.status } : {};

  const [rows, totalCount] = await Promise.all([
    prisma.supportTicket.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: {
        ...ticketSelect,
        user: { select: { id: true, email: true } },
      },
    }),
    prisma.supportTicket.count({ where }),
  ]);

  return {
    tickets: rows.map((r) => toTicketDto(r, { includeUser: true })),
    totalCount,
  };
}

export async function getAdmin(ticketId: string) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: ticketId },
    select: {
      ...ticketSelect,
      user: { select: { id: true, email: true } },
      activities: {
        orderBy: { createdAt: "asc" },
        select: activitySelect,
      },
    },
  });

  if (!ticket) throw new ApiError(404, "Support ticket not found");

  return toTicketDto(ticket, { includeUser: true, includeActivity: true });
}

export async function updateStatus(input: {
  ticketId: string;
  actorUserId: string;
  status: SupportTicketStatus;
  reason?: string;
}) {
  const ticket = await prisma.supportTicket.findUnique({
    where: { id: input.ticketId },
    select: { id: true, status: true },
  });

  if (!ticket) throw new ApiError(404, "Support ticket not found");

  const fromStatus = ticket.status;
  const toStatus = input.status;

  if (fromStatus === toStatus) {
    throw new ApiError(400, "Ticket is already in that status");
  }

  const reasonTrimmed = input.reason?.trim() ?? "";

  if (fromStatus === "resolved" && toStatus === "pending") {
    if (!reasonTrimmed) {
      throw new ApiError(400, "A reason is required when reopening a ticket");
    }
  }

  const label =
    toStatus === "resolved" ? "Stamped closed by Kalzo" : "Reopened by Kalzo";

  const reason = reasonTrimmed || null;

  await prisma.$transaction([
    prisma.supportTicket.update({
      where: { id: input.ticketId },
      data: { status: toStatus },
    }),
    prisma.supportTicketActivity.create({
      data: {
        ticketId: input.ticketId,
        actorUserId: input.actorUserId,
        fromStatus,
        toStatus,
        label,
        reason: reason || null,
      },
    }),
  ]);

  void supportNotify.notifyUserSupportStatus({
    ticketId: input.ticketId,
    status: toStatus,
  });

  return getAdmin(input.ticketId);
}