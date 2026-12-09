import type { Request, Response } from "express";
import { z } from "zod";
import * as supportService from "../services/support.service";
import { SUPPORT_TICKET_CATEGORIES } from "../services/support.service";
import { ApiError } from "../utils/apiError";
import { paginationMeta, parsePagination } from "../utils/pagination";
import { sendSuccess } from "../utils/response";

const ticketStatusSchema = z.enum(["pending", "resolved"]);

const optionalStatusQuery = z
  .object({
    status: ticketStatusSchema.optional(),
  })
  .passthrough();

const createSchema = z.object({
  category: z.enum(SUPPORT_TICKET_CATEGORIES, {
    message: "Invalid support ticket category",
  }),
  subject: z.string().trim().min(1, "Subject is required").max(500),
  body: z.string().trim().min(1, "Message body is required").max(10000),
  bookingId: z.uuid().optional().nullable(),
});

const updateStatusSchema = z.object({
  status: ticketStatusSchema,
  reason: z.string().trim().max(5000).optional(),
});

/** POST /support/tickets */
export async function createTicket(req: Request, res: Response) {
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid ticket payload");
  }

  const ticket = await supportService.createTicket({
    userId: req.user!.id,
    category: parsed.data.category,
    subject: parsed.data.subject,
    body: parsed.data.body,
    bookingId: parsed.data.bookingId ?? null,
  });

  sendSuccess(res, { ticket }, 201);
}

/** GET /support/tickets */
export async function listMyTickets(req: Request, res: Response) {
  const q = parsePagination(req.query);
  const statusParsed = optionalStatusQuery.safeParse(req.query);
  if (!statusParsed.success) {
    throw new ApiError(400, statusParsed.error.issues[0]?.message ?? "Invalid query");
  }

  const { tickets, totalCount } = await supportService.listForUser(req.user!.id, {
    limit: q.limit,
    offset: q.offset,
    status: statusParsed.data.status,
  });

  sendSuccess(res, {
    tickets,
    pagination: paginationMeta(totalCount, q),
  });
}

/** GET /support/tickets/:id */
export async function getMyTicket(req: Request, res: Response) {
  const ticket = await supportService.getForUser(req.user!.id, String(req.params.id));
  sendSuccess(res, { ticket });
}

/** GET /admin/support/tickets */
export async function listAdminTickets(req: Request, res: Response) {
  const q = parsePagination(req.query);
  const statusParsed = optionalStatusQuery.safeParse(req.query);
  if (!statusParsed.success) {
    throw new ApiError(400, statusParsed.error.issues[0]?.message ?? "Invalid query");
  }

  const { tickets, totalCount } = await supportService.listAdmin({
    limit: q.limit,
    offset: q.offset,
    status: statusParsed.data.status,
  });

  sendSuccess(res, {
    tickets,
    pagination: paginationMeta(totalCount, q),
  });
}

/** GET /admin/support/tickets/:id */
export async function getAdminTicket(req: Request, res: Response) {
  const ticket = await supportService.getAdmin(String(req.params.id));
  sendSuccess(res, { ticket });
}

/** PATCH /admin/support/tickets/:id/status */
export async function patchAdminTicketStatus(req: Request, res: Response) {
  const parsed = updateStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new ApiError(400, parsed.error.issues[0]?.message ?? "Invalid status payload");
  }

  const ticket = await supportService.updateStatus({
    ticketId: String(req.params.id),
    actorUserId: req.user!.id,
    status: parsed.data.status,
    reason: parsed.data.reason,
  });

  sendSuccess(res, {
    message: "Ticket status updated.",
    ticket,
  });
}