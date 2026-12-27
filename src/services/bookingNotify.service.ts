import { prisma } from "../lib/prisma";
import { formatDateOnly } from "../utils/weekdays";
import * as notificationService from "./notification.service";

function statusLabel(status: string) {
  return status.replace(/_/g, " ");
}

/** After payment succeeds — notify the artist (not on unpaid create). */
export async function notifyArtistBookingPaid(bookingId: string) {
  console.log("[notify] notifyArtistBookingPaid start bookingId=", bookingId);

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      eventDate: true,
      amountInr: true,
      paymentStatus: true,
      artist: { select: { userId: true, stageName: true } },
      customer: {
        select: {
          customerProfile: { select: { fullName: true } },
        },
      },
    },
  });

  if (!booking) {
    console.warn("[notify] booking not found", bookingId);
    return;
  }
  if (!booking.artist?.userId) {
    console.warn("[notify] booking has no artist.userId", bookingId);
    return;
  }

  console.log("[notify] will push to ARTIST", {
    artistUserId: booking.artist.userId,
    stageName: booking.artist.stageName,
    paymentStatus: booking.paymentStatus,
  });

  const patron =
    booking.customer.customerProfile?.fullName?.trim() || "A patron";
  const date = formatDateOnly(booking.eventDate);
  const amount = `₹${booking.amountInr.toLocaleString("en-IN")}`;

  const result = await notificationService.notifyUser({
    userId: booking.artist.userId,
    kind: "booking",
    title: "New booking invitation",
    body: `${patron} booked you for ${date} · ${amount}. Open to accept or decline.`,
    bookingId: booking.id,
    data: {
      status: "pending",
      audience: "artist",
    },
  });

  console.log("[notify] notifyArtistBookingPaid result", result);
}

/** After artist changes booking status — notify the customer. */
export async function notifyCustomerBookingStatus(input: {
  bookingId: string;
  status: string;
}) {
  console.log("[notify] notifyCustomerBookingStatus start", input);

  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: {
      id: true,
      eventDate: true,
      customerUserId: true,
      artist: { select: { stageName: true } },
    },
  });
  if (!booking) {
    console.warn("[notify] booking not found for customer push", input.bookingId);
    return;
  }

  console.log("[notify] will push to CUSTOMER", {
    customerUserId: booking.customerUserId,
    status: input.status,
  });

  const artist = booking.artist.stageName?.trim() || "Your artist";
  const date = formatDateOnly(booking.eventDate);
  const label = statusLabel(input.status);

  const result = await notificationService.notifyUser({
    userId: booking.customerUserId,
    kind: "booking",
    title: `Booking ${label}`,
    body: `${artist} updated your ${date} booking to “${label}”.`,
    bookingId: booking.id,
    data: {
      status: input.status,
      audience: "customer",
    },
  });

  console.log("[notify] notifyCustomerBookingStatus result", result);
}

/** Notify an artist when a pre-arrival accepted booking is cancelled by the patron. */
export async function notifyArtistBookingCancelled(input: {
  artistProfileId: string;
  bookingId: string;
  eventDate: Date;
}) {
  const artist = await prisma.artistProfile.findUnique({
    where: { id: input.artistProfileId },
    select: { userId: true },
  });
  if (!artist?.userId) return;

  const date = formatDateOnly(input.eventDate);
  await notificationService.notifyUser({
    userId: artist.userId,
    kind: "booking",
    title: "Booking cancelled by patron",
    body: `The patron cancelled the booking for ${date}. This calendar date is now open again.`,
    bookingId: input.bookingId,
    data: {
      status: "cancelled",
      audience: "artist",
    },
  });
}
