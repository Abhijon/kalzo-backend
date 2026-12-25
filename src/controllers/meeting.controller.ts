import type { Request, Response } from "express";
import * as meetingService from "../services/meeting.service";
import { refreshMeetingReminders } from "../services/meetingReminder.service";
import { paginationMeta, parsePagination } from "../utils/pagination";
import { sendSuccess } from "../utils/response";

/** POST /conversations/:id/meetings — either participant requests a Zoom call */
export async function requestMeeting(req: Request, res: Response) {
  const meeting = await meetingService.requestMeeting({
    conversationId: String(req.params.id || "").trim(),
    userId: req.user!.id,
    eventAt: new Date(req.body.eventAt),
    durationMinutes: Number(req.body.durationMinutes ?? 30),
    recordingConsent: Boolean(req.body.recordingConsent),
  });
  sendSuccess(res, { meeting }, 201);
}

/** GET /meetings — calls across all of my conversations (Scheduled Calls tab) */
export async function listMeetings(req: Request, res: Response) {
  const q = parsePagination({
    page: req.query.page ?? 1,
    limit: req.query.limit ?? 10,
  });
  const scope = req.query.scope === "past" ? "past" : "upcoming";
  const { meetings, totalCount } = await meetingService.listForUser(req.user!.id, {
    limit: q.limit,
    offset: q.offset,
    scope,
  });
  sendSuccess(res, { meetings, pagination: paginationMeta(totalCount, q) });
}

/** POST /meetings/:id/decision — accept (creates the Zoom meeting) or decline */
export async function decideMeeting(req: Request, res: Response) {
  const meeting = await meetingService.decideMeeting({
    meetingId: String(req.params.id || "").trim(),
    userId: req.user!.id,
    accept: Boolean(req.body.accept),
  });
  // The newly confirmed call may be the next one due a reminder.
  if (meeting.status === "scheduled") refreshMeetingReminders();
  sendSuccess(res, { meeting });
}

/** POST /meetings/:id/cancel */
export async function cancelMeeting(req: Request, res: Response) {
  const meeting = await meetingService.cancelMeeting({
    meetingId: String(req.params.id || "").trim(),
    userId: req.user!.id,
  });
  sendSuccess(res, { meeting });
}
