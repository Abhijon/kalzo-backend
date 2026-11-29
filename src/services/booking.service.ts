import type { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { newBookingCodes } from "../utils/bookingCodes";
import {
  BOOKING_STATUS,
  DATE_LOCK_STATUSES,
  REFUND_STATUS,
} from "../utils/bookingStatus";
import { priceDiffTag, quoteArtistForVenue } from "../utils/bookingQuote";
import { PAYMENT_STATUS } from "../utils/paymentStatus";
import { weekdayFromDate } from "../utils/weekdays";
import { VERIFICATION_STATUS } from "../utils/verification";

export const bookingSelect = {
  id: true,
  customerUserId: true,
  artistProfileId: true,
  eventDate: true,
  address: true,
  guests: true,
  note: true,
  amountInr: true,
  status: true,
  paymentStatus: true,
  paymentIdempotencyKey: true,
  razorpayOrderId: true,
  razorpayPaymentId: true,
  paidAt: true,
  originalArtistProfileId: true,
  reassignedFromBookingId: true,
  reassignmentCount: true,
  reassignedAt: true,
  totalPaidInr: true,
  supplementaryOrderId: true,
  supplementaryPaymentId: true,
  supplementaryAmountInr: true,
  excessAmountInr: true,
  pendingReassignArtistId: true,
  refundStatus: true,
  refundAmountInr: true,
  refundRazorpayId: true,
  refundProcessedAt: true,
  refundError: true,
  arrivalCode: true,
  closingCode: true,
  arrivalAttempts: true,
  closingAttempts: true,
  venueVideoPath: true,
  payoutStatus: true,
  createdAt: true,
  updatedAt: true,
  review: {
    select: {
      id: true,
      rating: true,
      body: true,
      tags: true,
      createdAt: true,
    },
  },
  artist: {
    select: {
      id: true,
      stageName: true,
      discipline: true,
      subcategory: true,
      photoPath: true,
      rateInr: true,
      pricingUnit: true,
      travelSetting: true,
      travelChargeInr: true,
      stayChargeInr: true,
      cityRates: true,
      baseCity: true,
      user: { select: { id: true, email: true } },
    },
  },
  customer: {
    select: {
      id: true,
      email: true,
      customerProfile: {
        select: { fullName: true, mobileNumber: true, location: true },
      },
    },
  },
} satisfies Prisma.BookingSelect;

export type BookingCreateInput = {
  customerUserId: string;
  artistProfileId: string;
  eventDate: Date;
  address: string;
  guests?: string | null;
  note?: string | null;
  amountInr?: number;
};

export function createBooking(data: BookingCreateInput) {
  return prisma.booking.create({
    data: {
      customerUserId: data.customerUserId,
      artistProfileId: data.artistProfileId,
      eventDate: data.eventDate,
      address: data.address,
      guests: data.guests ?? null,
      note: data.note ?? null,
      amountInr: data.amountInr ?? 0,
      status: "pending",
    },
    select: bookingSelect,
  });
}

export function findBookingById(id: string) {
  return prisma.booking.findUnique({ where: { id }, select: bookingSelect });
}

export async function listCustomerBookings(
  customerUserId: string,
  opts: { limit: number; offset: number },
) {
  const where = { customerUserId };
  const [bookings, totalCount] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: bookingSelect,
    }),
    prisma.booking.count({ where }),
  ]);
  return { bookings, totalCount };
}

/** Artist inbox: only paid bookings (unpaid / order-created stay customer-only). */
export async function listArtistBookings(
  artistProfileId: string,
  opts: { limit: number; offset: number; status?: BookingStatus },
) {
  const where = {
    artistProfileId,
    paymentStatus: PAYMENT_STATUS.PAID,
    ...(opts.status ? { status: opts.status } : {}),
  };
  const [bookings, totalCount] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: bookingSelect,
    }),
    prisma.booking.count({ where }),
  ]);
  return { bookings, totalCount };
}

export function updateBookingStatus(id: string, status: BookingStatus) {
  return prisma.booking.update({
    where: { id },
    data: { status },
    select: bookingSelect,
  });
}

export function updateBookingFields(
  id: string,
  data: Prisma.BookingUpdateInput,
) {
  return prisma.booking.update({
    where: { id },
    data,
    select: bookingSelect,
  });
}

/** Mint OTPs for paid bookings created before the OTP flow shipped. */
export async function ensureBookingCodes(id: string) {
  const row = await prisma.booking.findUnique({
    where: { id },
    select: { arrivalCode: true, closingCode: true, paymentStatus: true },
  });
  if (!row || row.paymentStatus !== PAYMENT_STATUS.PAID) return findBookingById(id);
  if (
    row.arrivalCode &&
    row.closingCode &&
    row.arrivalCode.length === 6 &&
    row.closingCode.length === 6
  ) {
    return findBookingById(id);
  }

  const codes = newBookingCodes();
  return prisma.booking.update({
    where: { id },
    data: {
      arrivalCode: row.arrivalCode || codes.arrival,
      closingCode: row.closingCode || codes.closing,
    },
    select: bookingSelect,
  });
}

/** Only locked/active stages block a date — unpaid/paid pending stay open. */
export function countBlockingBookingsForDate(
  artistProfileId: string,
  eventDate: Date,
  excludeBookingId?: string,
) {
  return prisma.booking.count({
    where: {
      artistProfileId,
      eventDate,
      status: { in: [...DATE_LOCK_STATUSES] },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
  });
}

export async function findSameCustomerPaidBooking(input: {
  customerUserId: string;
  artistProfileId: string;
  eventDate: Date;
}) {
  return prisma.booking.findFirst({
    where: {
      customerUserId: input.customerUserId,
      artistProfileId: input.artistProfileId,
      eventDate: input.eventDate,
      paymentStatus: PAYMENT_STATUS.PAID,
      status: { in: [BOOKING_STATUS.PENDING, BOOKING_STATUS.ACCEPTED, ...DATE_LOCK_STATUSES] },
    },
    select: { id: true },
  });
}

/**
 * Accept one paid booking and lock the date:
 * - competing paid pending → artist_unavailable
 * - unpaid drafts → cancelled
 */
export async function acceptBookingAndLockDate(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const current = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        artistProfileId: true,
        eventDate: true,
        status: true,
        paymentStatus: true,
      },
    });
    if (!current) throw new Error("BOOKING_NOT_FOUND");
    if (current.paymentStatus !== PAYMENT_STATUS.PAID) throw new Error("NOT_PAID");
    if (current.status !== BOOKING_STATUS.PENDING) throw new Error("NOT_PENDING");

    let accepted;
    try {
      accepted = await tx.booking.update({
        where: { id: bookingId },
        data: { status: BOOKING_STATUS.ACCEPTED },
        select: bookingSelect,
      });
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === "P2002") throw new Error("DATE_LOCKED");
      throw err;
    }

    const competing = await tx.booking.findMany({
      where: {
        artistProfileId: accepted.artistProfileId,
        eventDate: accepted.eventDate,
        id: { not: bookingId },
        paymentStatus: PAYMENT_STATUS.PAID,
        status: BOOKING_STATUS.PENDING,
      },
      select: { id: true },
    });

    if (competing.length > 0) {
      await tx.booking.updateMany({
        where: { id: { in: competing.map((c) => c.id) } },
        data: { status: BOOKING_STATUS.ARTIST_UNAVAILABLE },
      });
    }

    await tx.booking.updateMany({
      where: {
        artistProfileId: accepted.artistProfileId,
        eventDate: accepted.eventDate,
        id: { not: bookingId },
        paymentStatus: { not: PAYMENT_STATUS.PAID },
        status: BOOKING_STATUS.PENDING,
      },
      data: { status: BOOKING_STATUS.CANCELLED },
    });

    return { accepted, competingIds: competing.map((c) => c.id) };
  });
}

/** After payment succeeds: if date already locked, mark artist_unavailable. */
export async function applyLatePaymentDateLock(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      artistProfileId: true,
      eventDate: true,
      status: true,
      paymentStatus: true,
    },
  });
  if (!booking || booking.paymentStatus !== PAYMENT_STATUS.PAID) return null;
  if (booking.status !== BOOKING_STATUS.PENDING) return findBookingById(bookingId);

  const locked = await countBlockingBookingsForDate(
    booking.artistProfileId,
    booking.eventDate,
    booking.id,
  );
  if (locked > 0) {
    return prisma.booking.update({
      where: { id: bookingId },
      data: { status: BOOKING_STATUS.ARTIST_UNAVAILABLE },
      select: bookingSelect,
    });
  }
  return findBookingById(bookingId);
}

function venueCityFromBooking(booking: {
  address: string;
  customer?: { customerProfile?: { location?: string | null } | null } | null;
  artist?: { baseCity?: string | null } | null;
}) {
  const loc = booking.customer?.customerProfile?.location?.trim();
  if (loc) return loc;
  const parts = booking.address.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2] || parts[parts.length - 1] || "";
  return booking.artist?.baseCity?.trim() || "";
}

export async function findAlternativeArtists(bookingId: string) {
  const booking = await findBookingById(bookingId);
  if (!booking) return null;

  const totalPaid = booking.totalPaidInr > 0 ? booking.totalPaidInr : booking.amountInr;
  const city = venueCityFromBooking(booking);
  const weekday = weekdayFromDate(booking.eventDate);
  const discipline = booking.artist.discipline;

  const candidates = await prisma.artistProfile.findMany({
    where: {
      id: { not: booking.artistProfileId },
      verificationStatus: VERIFICATION_STATUS.VERIFIED,
      ...(discipline ? { discipline } : {}),
      availabilityWeekdays: {
        some: { weekday, isActive: true },
      },
    },
    select: {
      id: true,
      stageName: true,
      discipline: true,
      subcategory: true,
      photoPath: true,
      rateInr: true,
      pricingUnit: true,
      travelSetting: true,
      travelChargeInr: true,
      stayChargeInr: true,
      cityRates: true,
      baseCity: true,
      user: { select: { id: true, email: true } },
    },
    take: 40,
  });

  const alternatives = [];
  for (const artist of candidates) {
    const blocking = await countBlockingBookingsForDate(artist.id, booking.eventDate);
    if (blocking > 0) continue;
    try {
      const quote = quoteArtistForVenue(artist, { city, quantity: 1 });
      const { priceDiffInr, priceTag } = priceDiffTag(quote.totalRateInr, totalPaid);
      alternatives.push({
        artistProfileId: artist.id,
        stageName: artist.stageName,
        discipline: artist.discipline,
        subcategory: artist.subcategory,
        baseCity: artist.baseCity,
        photoPath: artist.photoPath,
        rateInr: quote.rate,
        travelInr: quote.travel,
        stayInr: quote.stay,
        feeInr: quote.fee,
        totalRateInr: quote.totalRateInr,
        priceDiffInr,
        priceTag,
      });
    } catch {
      // skip unpriced artists
    }
  }

  alternatives.sort((a, b) => a.totalRateInr - b.totalRateInr);
  return { booking, totalPaidInr: totalPaid, venueCity: city, alternatives };
}

export { REFUND_STATUS, BOOKING_STATUS, PAYMENT_STATUS };
