import { prisma } from "../lib/prisma";
import * as notificationService from "./notification.service";

/** After admin stamps or reopens a desk note — push the ticket owner. */
export async function notifyUserSupportStatus(input: {
  ticketId: string;
  status: "pending" | "resolved";
}) {
  console.log("[notify] notifyUserSupportStatus start", input);

  const ticket = await prisma.supportTicket.findUnique({
    where: { id: input.ticketId },
    select: {
      id: true,
      number: true,
      subject: true,
      userId: true,
      status: true,
    },
  });

  if (!ticket) {
    console.warn("[notify] support ticket not found", input.ticketId);
    return;
  }

  const path = `/support?ticket=${encodeURIComponent(ticket.id)}`;
  const closed = input.status === "resolved";

  const result = await notificationService.notifyUser({
    userId: ticket.userId,
    kind: "support",
    title: closed ? "Note solved" : "Note reopened",
    body: closed
      ? `${ticket.number} · “${ticket.subject}” was stamped closed.`
      : `${ticket.number} · “${ticket.subject}” is awaiting Kalzo again.`,
    ticketId: ticket.id,
    data: {
      status: input.status,
      ticketId: ticket.id,
      ticketNumber: ticket.number,
      url: path,
      path,
    },
  });

  console.log("[notify] notifyUserSupportStatus result", result);
}
