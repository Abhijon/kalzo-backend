import type { Request, Response } from "express";
import * as artistService from "../services/artist.service";
import * as availabilityService from "../services/availability.service";
import * as bookingNotify from "../services/bookingNotify.service";
import * as bookingService from "../services/booking.service";
import * as mediaService from "../services/media.service";
import * as paymentService from "../services/payment.service";
import * as walletService from "../services/wallet.service";
import { prisma } from "../lib/prisma";
import { serviceFee } from "../utils/walletMoney";
import { getRazorpayClient, inrToPaise, razorpayKeyId, verifyPaymentSignature } from "../lib/razorpay";
import { ApiError } from "../utils/apiError";
import { isBookingOtp, matchesBookingOtp, normalizeOtp } from "../utils/bookingCodes";
import {
  BOOKING_STATUS,
  BOOKING_STATUSES,
  OTP_MAX_ATTEMPTS,
  REFUND_STATUS,
  canTransition,
  type BookingStatusValue,
} from "../utils/bookingStatus";
import { priceDiffTag, quoteArtistForVenue } from "../utils/bookingQuote";
import { effectiveTotalPaidInr, toBookingDto } from "../utils/bookingResponse";
import { paginationMeta, parsePagination } from "../utils/pagination";
import { PAYMENT_STATUS } from "../utils/paymentStatus";
import { sendSuccess } from "../utils/response";
import { VERIFICATION_STATUS } from "../utils/verification";
import { weekdayName } from "../utils/weekdays";
import { publicUrl } from "../services/media.service";

async function loadArtistPaidBooking(req: Request) {
  const profile = await artistService.ensureProfileByUserId(req.user!.id);
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (
    !booking ||
    booking.artistProfileId !== profile.id ||
    booking.paymentStatus !== PAYMENT_STATUS.PAID
  ) {
    throw new ApiError(404, "Booking not found");
  }
  return { profile, booking };
}

/** GET /booking-statuses — public list of BookingStatus enum values */
export async function listBookingStatuses(_req: Request, res: Response) {
  sendSuccess(res, { statuses: BOOKING_STATUSES });
}

/** POST /bookings — customer books a calendar date (weekday must be active). No payment. */
export async function createBooking(req: Request, res: Response) {
  const artistProfileId = String(req.body.artistId ?? req.body.artistProfileId ?? "").trim();
  const eventDateStr = String(req.body.eventDate ?? req.body.date ?? "").trim();
  const eventTime = req.body.eventTime != null ? String(req.body.eventTime).trim() || null : null;
  const address = String(req.body.address ?? "").trim();
  const guests = req.body.guests != null ? String(req.body.guests).trim() : null;
  const note = req.body.note != null ? String(req.body.note).trim() : null;

  if (!artistProfileId) throw new ApiError(400, "artistId is required");
  const eventDate = availabilityService.parseDateOnly(eventDateStr);
  if (!eventDate) throw new ApiError(400, "eventDate must be YYYY-MM-DD");
  if (address.length < 5) throw new ApiError(400, "Please enter a venue address");

  const artist = await artistService.findProfileById(artistProfileId);
  if (!artist || artist.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw new ApiError(404, "Artist not found");
  }

  const weekday = availabilityService.weekdayFromDate(eventDate);
  const open = await availabilityService.isWeekdayActive(artist.id, weekday);
  if (!open) {
    throw new ApiError(
      400,
      `${weekdayName(weekday)} is not available for this artist`,
    );
  }

  const blocking = await bookingService.countBlockingBookingsForDate(artist.id, eventDate);
  if (blocking > 0) {
    throw new ApiError(409, "This date is already booked with this artist");
  }

  const existingSameCustomer = await bookingService.findSameCustomerPaidBooking({
    customerUserId: req.user!.id,
    artistProfileId: artist.id,
    eventDate,
  });
  if (existingSameCustomer) {
    throw new ApiError(
      409,
      "You already have an active paid booking with this artist on this date.",
    );
  }

  // amountInr = artist earnings (performance + travel + stay).
  // platformFeeInr = Kalzo fee on that subtotal; customer pays amount + fee.
  // Legacy clients may send patron total as amountInr — if platformFeeInr is omitted
  // we treat amountInr as artist amount and compute fee from it.
  let amountInr =
    typeof req.body.amountInr === "number" && req.body.amountInr >= 0
      ? Math.floor(req.body.amountInr)
      : (artist.rateInr ?? 0);
  let platformFeeInr =
    typeof req.body.platformFeeInr === "number" && req.body.platformFeeInr >= 0
      ? Math.floor(req.body.platformFeeInr)
      : serviceFee(amountInr);

  // If client sent artistAmountInr explicitly, prefer it.
  if (typeof req.body.artistAmountInr === "number" && req.body.artistAmountInr >= 0) {
    amountInr = Math.floor(req.body.artistAmountInr);
    platformFeeInr =
      typeof req.body.platformFeeInr === "number" && req.body.platformFeeInr >= 0
        ? Math.floor(req.body.platformFeeInr)
        : serviceFee(amountInr);
  }

  const booking = await bookingService.createBooking({
    customerUserId: req.user!.id,
    artistProfileId: artist.id,
    eventDate,
    eventTime,
    address,
    guests,
    note,
    amountInr,
    platformFeeInr,
  });

  sendSuccess(
    res,
    {
      message: "Booking created. Complete payment to send the invitation to the artist.",
      booking: toBookingDto(booking, "customer"),
    },
    201,
  );
}

export async function listMyBookings(req: Request, res: Response) {
  const q = parsePagination(req.query);
  const rawStatus = req.query.status != null ? String(req.query.status).trim() : "";
  let status: BookingStatusValue | undefined;
  if (rawStatus && rawStatus !== "all") {
    if (!BOOKING_STATUSES.includes(rawStatus as BookingStatusValue)) {
      throw new ApiError(
        400,
        `status must be one of: ${BOOKING_STATUSES.join(", ")}`,
      );
    }
    status = rawStatus as BookingStatusValue;
  }
  const search = String(req.query.q ?? req.query.search ?? "").trim() || undefined;

  const { bookings, totalCount } = await bookingService.listCustomerBookings(
    req.user!.id,
    { limit: q.limit, offset: q.offset, status, q: search },
  );
  sendSuccess(res, {
    bookings: bookings.map((b) => toBookingDto(b, "customer")),
    pagination: paginationMeta(totalCount, q),
  });
}

export async function getBookingById(req: Request, res: Response) {
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");

  const userId = req.user!.id;
  const myArtist = await artistService.findProfileByUserId(userId);
  const isCustomer = booking.customerUserId === userId;
  const isArtist = myArtist?.id === booking.artistProfileId;
  if (!isCustomer && !isArtist) {
    throw new ApiError(403, "You do not have access to this booking");
  }
  // Artists only see the booking after payment succeeds.
  if (isArtist && !isCustomer && booking.paymentStatus !== PAYMENT_STATUS.PAID) {
    throw new ApiError(404, "Booking not found");
  }

  sendSuccess(res, {
    booking: toBookingDto(booking, isCustomer ? "customer" : "artist"),
  });
}

/** GET /bookings/:id/codes — patron-only OTP reveal for the current stage. */
export async function getBookingCodes(req: Request, res: Response) {
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking || booking.customerUserId !== req.user!.id) {
    throw new ApiError(404, "Booking not found");
  }
  if (booking.paymentStatus !== PAYMENT_STATUS.PAID) {
    throw new ApiError(400, "Codes are available after payment");
  }

  const withCodes = (await bookingService.ensureBookingCodes(booking.id)) ?? booking;
  const dto = toBookingDto(withCodes, "customer");
  sendSuccess(res, {
    codeReveal: dto.codeReveal,
    arrivalCode: dto.arrivalCode,
    closingCode: dto.closingCode,
    status: booking.status,
  });
}

export async function listArtistBookings(req: Request, res: Response) {
  const profile = await artistService.ensureProfileByUserId(req.user!.id);
  const q = parsePagination(req.query);
  const raw = req.query.status != null ? String(req.query.status).trim() : "";
  let status: BookingStatusValue | undefined;
  if (raw) {
    if (!BOOKING_STATUSES.includes(raw as BookingStatusValue)) {
      throw new ApiError(
        400,
        `status must be one of: ${BOOKING_STATUSES.join(", ")}`,
      );
    }
    status = raw as BookingStatusValue;
  }

  const search = String(req.query.q ?? req.query.search ?? "").trim() || undefined;
  const { bookings, totalCount } = await bookingService.listArtistBookings(
    profile.id,
    { limit: q.limit, offset: q.offset, status, q: search },
  );
  sendSuccess(res, {
    status: status ?? "all",
    bookings: bookings.map((b) => toBookingDto(b, "artist")),
    pagination: paginationMeta(totalCount, q),
  });
}

export async function updateBookingStatus(req: Request, res: Response) {
  const { booking } = await loadArtistPaidBooking(req);

  const status = String(req.body.status ?? "").trim() as BookingStatusValue;
  const allowed: BookingStatusValue[] = [
    BOOKING_STATUS.ACCEPTED,
    BOOKING_STATUS.REJECTED,
    BOOKING_STATUS.ARRIVED,
    BOOKING_STATUS.FINISHED,
  ];
  if (!allowed.includes(status)) {
    throw new ApiError(400, `status must be one of: ${allowed.join(", ")}`);
  }

  const from = booking.status as BookingStatusValue;
  if (!canTransition(from, status)) {
    throw new ApiError(400, `Cannot change booking from "${from}" to "${status}"`);
  }

  if (status === BOOKING_STATUS.ARRIVED) {
    await bookingService.ensureBookingCodes(booking.id);
  }

  if (status === BOOKING_STATUS.ACCEPTED) {
    try {
      const { accepted, competingIds } = await bookingService.acceptBookingAndLockDate(booking.id);
      try {
        await walletService.creditAdvanceForBooking(booking.id);
      } catch (walletErr) {
        console.error("[wallet] advance credit failed", booking.id, walletErr);
      }
      void bookingNotify.notifyCustomerBookingStatus({
        bookingId: booking.id,
        status: BOOKING_STATUS.ACCEPTED,
      });
      for (const id of competingIds) {
        void bookingNotify.notifyCustomerBookingStatus({
          bookingId: id,
          status: BOOKING_STATUS.ARTIST_UNAVAILABLE,
        });
      }
      sendSuccess(res, {
        message: "Booking accepted. This date is now locked for you.",
        booking: toBookingDto(accepted, "artist"),
        displacedCount: competingIds.length,
      });
      return;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "";
      if (msg === "DATE_LOCKED") {
        throw new ApiError(409, "Another booking was already accepted for this date");
      }
      if (msg === "NOT_PENDING" || msg === "NOT_PAID") {
        throw new ApiError(400, `Cannot change booking from "${from}" to "${status}"`);
      }
      throw err;
    }
  }

  const updated = await bookingService.updateBookingStatus(booking.id, status);

  void bookingNotify.notifyCustomerBookingStatus({ bookingId: booking.id, status });

  sendSuccess(res, {
    message: `Booking ${status.replace(/_/g, " ")}.`,
    booking: toBookingDto(updated, "artist"),
  });
}

/** POST /artist/bookings/:id/arrival/verify — patron arrival OTP. */
export async function verifyArrivalCode(req: Request, res: Response) {
  const { booking } = await loadArtistPaidBooking(req);
  if (booking.status !== BOOKING_STATUS.ARRIVED) {
    throw new ApiError(400, "Arrival OTP is only accepted after you mark venue arrival");
  }
  if ((booking.arrivalAttempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    throw new ApiError(429, "Too many incorrect arrival codes. Contact Kalzo support.");
  }

  const code = normalizeOtp(req.body.code);
  if (!isBookingOtp(code)) {
    throw new ApiError(400, "Enter the six-digit arrival OTP from the patron");
  }

  if (!matchesBookingOtp(code, booking.arrivalCode)) {
    const attempts = (booking.arrivalAttempts ?? 0) + 1;
    await bookingService.updateBookingFields(booking.id, { arrivalAttempts: attempts });
    const left = OTP_MAX_ATTEMPTS - attempts;
    throw new ApiError(
      400,
      left > 0
        ? `Incorrect arrival OTP. ${left} attempt${left === 1 ? "" : "s"} left.`
        : "Too many incorrect arrival codes. Contact Kalzo support.",
    );
  }

  const updated = await bookingService.updateBookingFields(booking.id, {
    status: BOOKING_STATUS.ARRIVAL_CONFIRMED,
    arrivalAttempts: 0,
  });

  void bookingNotify.notifyCustomerBookingStatus({
    bookingId: booking.id,
    status: BOOKING_STATUS.ARRIVAL_CONFIRMED,
  });

  sendSuccess(res, {
    message: "Arrival confirmed. Record your venue check-in video next.",
    booking: toBookingDto(updated, "artist"),
  });
}

/** POST /artist/bookings/:id/venue-video — live venue proof after arrival OTP. */
export async function submitVenueVideo(req: Request, res: Response) {
  const { profile, booking } = await loadArtistPaidBooking(req);
  if (booking.status !== BOOKING_STATUS.ARRIVAL_CONFIRMED) {
    throw new ApiError(400, "Confirm arrival OTP before submitting the venue video");
  }

  const path = String(req.body.path ?? req.body.venueVideoPath ?? "").trim();
  if (!path) throw new ApiError(400, "venue video path is required");

  const [safe] = await mediaService.assertOwnedMediaKeysExist(profile.userId, [path]);

  const updated = await bookingService.updateBookingFields(booking.id, {
    venueVideoPath: safe,
    status: BOOKING_STATUS.PERFORMING,
  });

  void bookingNotify.notifyCustomerBookingStatus({
    bookingId: booking.id,
    status: BOOKING_STATUS.PERFORMING,
  });

  sendSuccess(res, {
    message: "Venue video saved. Enjoy the performance — ask for the closing OTP when done.",
    booking: toBookingDto(updated, "artist"),
  });
}

/** POST /artist/bookings/:id/closing/verify — patron closing OTP. */
export async function verifyClosingCode(req: Request, res: Response) {
  const { booking } = await loadArtistPaidBooking(req);
  if (booking.status !== BOOKING_STATUS.FINISHED) {
    throw new ApiError(400, "Closing OTP is only accepted after you mark the show finished");
  }
  if ((booking.closingAttempts ?? 0) >= OTP_MAX_ATTEMPTS) {
    throw new ApiError(429, "Too many incorrect closing codes. Contact Kalzo support.");
  }

  const code = normalizeOtp(req.body.code);
  if (!isBookingOtp(code)) {
    throw new ApiError(400, "Enter the six-digit closing OTP from the patron");
  }

  if (!matchesBookingOtp(code, booking.closingCode)) {
    const attempts = (booking.closingAttempts ?? 0) + 1;
    await bookingService.updateBookingFields(booking.id, { closingAttempts: attempts });
    const left = OTP_MAX_ATTEMPTS - attempts;
    throw new ApiError(
      400,
      left > 0
        ? `Incorrect closing OTP. ${left} attempt${left === 1 ? "" : "s"} left.`
        : "Too many incorrect closing codes. Contact Kalzo support.",
    );
  }

  const updated = await bookingService.updateBookingFields(booking.id, {
    status: BOOKING_STATUS.COMPLETED,
    closingAttempts: 0,
    payoutStatus: "setup_required",
  });

  try {
    await walletService.creditBalanceForBooking(booking.id);
  } catch (walletErr) {
    console.error("[wallet] balance credit failed", booking.id, walletErr);
  }

  void bookingNotify.notifyCustomerBookingStatus({
    bookingId: booking.id,
    status: BOOKING_STATUS.COMPLETED,
  });

  sendSuccess(res, {
    message: "Show completed. Remaining 75% credited to your Kalzo wallet.",
    booking: toBookingDto(updated, "artist"),
  });
}

function assertPatronSelfServe(booking: {
  customerUserId: string;
  status: string;
  paymentStatus: string;
  refundStatus?: string;
  refundError?: string | null;
}, userId: string) {
  if (booking.customerUserId !== userId) throw new ApiError(404, "Booking not found");
  if (booking.paymentStatus !== PAYMENT_STATUS.PAID) {
    throw new ApiError(400, "Only paid bookings can use reassignment or refund");
  }
  const okStatus =
    booking.status === BOOKING_STATUS.ARTIST_UNAVAILABLE ||
    booking.status === BOOKING_STATUS.REJECTED;
  if (!okStatus) {
    throw new ApiError(400, `Booking status "${booking.status}" is not eligible for self-serve`);
  }
  if (booking.refundStatus === REFUND_STATUS.REFUNDED) {
    throw new ApiError(409, "A full refund has already been processed for this booking");
  }
  if (booking.refundError === "processing") {
    throw new ApiError(409, "A refund is currently processing for this booking");
  }
}

/** GET /bookings/:id/alternatives */
export async function getAlternatives(req: Request, res: Response) {
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  assertPatronSelfServe(booking, req.user!.id);

  const q = req.query.q != null ? String(req.query.q).trim() : undefined;
  const discipline = req.query.discipline != null ? String(req.query.discipline).trim() : undefined;

  const result = await bookingService.findAlternativeArtists(booking.id, { q, discipline });
  if (!result) throw new ApiError(404, "Booking not found");

  sendSuccess(res, {
    bookingId: booking.id,
    totalPaidInr: result.totalPaidInr,
    venueCity: result.venueCity,
    originalDiscipline: result.originalDiscipline,
    sameArtCount: result.sameArtCount,
    fallbackToAll: result.fallbackToAll,
    totalCount: result.totalCount,
    availableDisciplines: result.availableDisciplines,
    catalogDisciplines: result.catalogDisciplines,
    reassignmentCount: booking.reassignmentCount ?? 0,
    alternatives: result.alternatives.map((a) => ({
      ...a,
      photoUrl: a.photoPath ? publicUrl(a.photoPath) : null,
      photoPath: undefined,
    })),
  });
}

/** POST /bookings/:id/reassign — { targetArtistProfileId } */
export async function reassignBooking(req: Request, res: Response) {
  const targetArtistProfileId = String(req.body.targetArtistProfileId ?? "").trim();
  if (!targetArtistProfileId) throw new ApiError(400, "targetArtistProfileId is required");

  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  assertPatronSelfServe(booking, req.user!.id);

  const artist = await artistService.findProfileById(targetArtistProfileId);
  if (!artist || artist.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw new ApiError(404, "Target artist not found");
  }
  if (artist.id === booking.artistProfileId) {
    throw new ApiError(400, "Choose a different artist");
  }

  const blocking = await bookingService.countBlockingBookingsForDate(
    artist.id,
    booking.eventDate,
  );
  if (blocking > 0) {
    throw new ApiError(409, "This artist is already locked for that date");
  }

  const weekday = availabilityService.weekdayFromDate(booking.eventDate);
  const open = await availabilityService.isWeekdayActive(artist.id, weekday);
  if (!open) throw new ApiError(400, "Target artist is not available on that weekday");

  const city =
    booking.customer.customerProfile?.location?.trim() ||
    booking.artist.baseCity?.trim() ||
    "";
  let quote;
  try {
    quote = quoteArtistForVenue(artist, { city, quantity: 1 });
  } catch {
    throw new ApiError(400, "This artist has not set a price yet");
  }

  const totalPaid = effectiveTotalPaidInr(booking);
  const { priceDiffInr, priceTag } = priceDiffTag(quote.totalRateInr, totalPaid);

  if (priceTag === "pay_difference") {
    sendSuccess(res, {
      success: false,
      requiresPayment: true,
      differenceInr: priceDiffInr,
      totalRateInr: quote.totalRateInr,
      totalPaidInr: totalPaid,
      targetArtistProfileId: artist.id,
      priceTag,
    });
    return;
  }

  const originalArtistId = booking.originalArtistProfileId || booking.artistProfileId;

  if (priceTag === "refund_difference") {
    const refundAmount = Math.abs(priceDiffInr);
    let refundId: string;
    try {
      const refund = await paymentService.executeInstantRazorpayRefund({
        razorpayPaymentId: booking.razorpayPaymentId!,
        amountInr: refundAmount,
        notes: {
          bookingId: booking.id,
          reason: "reassignment_price_difference",
          targetArtistId: artist.id,
        },
      });
      refundId = refund.id;
    } catch (err) {
      await bookingService.updateBookingFields(booking.id, {
        refundStatus: REFUND_STATUS.FAILED,
        refundError: err instanceof ApiError ? err.message : "Razorpay refund failed",
      });
      throw err;
    }

    const allRefundIds = booking.refundRazorpayId
      ? `${booking.refundRazorpayId}, ${refundId}`
      : refundId;

    const updated = await bookingService.updateBookingFields(booking.id, {
      artist: { connect: { id: artist.id } },
      status: BOOKING_STATUS.PENDING,
      amountInr: quote.totalRateInr,
      totalPaidInr: quote.totalRateInr,
      excessAmountInr: (booking.excessAmountInr || 0) + refundAmount,
      refundStatus: REFUND_STATUS.PARTIAL_REFUNDED,
      refundAmountInr: (booking.refundAmountInr || 0) + refundAmount,
      refundRazorpayId: allRefundIds,
      refundProcessedAt: new Date(),
      refundError: null,
      originalArtistProfileId: originalArtistId,
      reassignmentCount: { increment: 1 },
      reassignedAt: new Date(),
      pendingReassignArtistId: null,
      supplementaryOrderId: null,
      supplementaryPaymentId: null,
      supplementaryAmountInr: 0,
    });

    void bookingNotify.notifyArtistBookingPaid(updated.id);

    sendSuccess(res, {
      success: true,
      refundedDifference: true,
      requiresPayment: false,
      refundAmountInr: refundAmount,
      refundRazorpayId: refundId,
      booking: toBookingDto(updated, "customer"),
    });
    return;
  }

  // Equal price — immediate transfer
  const updated = await bookingService.updateBookingFields(booking.id, {
    artist: { connect: { id: artist.id } },
    status: BOOKING_STATUS.PENDING,
    amountInr: quote.totalRateInr,
    originalArtistProfileId: originalArtistId,
    reassignmentCount: { increment: 1 },
    reassignedAt: new Date(),
    pendingReassignArtistId: null,
  });

  void bookingNotify.notifyArtistBookingPaid(updated.id);

  sendSuccess(res, {
    success: true,
    requiresPayment: false,
    refundedDifference: false,
    booking: toBookingDto(updated, "customer"),
  });
}

/** POST /bookings/:id/reassign/pay-difference */
export async function payReassignDifference(req: Request, res: Response) {
  const targetArtistProfileId = String(req.body.targetArtistProfileId ?? "").trim();
  if (!targetArtistProfileId) throw new ApiError(400, "targetArtistProfileId is required");

  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  assertPatronSelfServe(booking, req.user!.id);

  const artist = await artistService.findProfileById(targetArtistProfileId);
  if (!artist || artist.verificationStatus !== VERIFICATION_STATUS.VERIFIED) {
    throw new ApiError(404, "Target artist not found");
  }

  const city =
    booking.customer.customerProfile?.location?.trim() ||
    booking.artist.baseCity?.trim() ||
    "";
  let quote;
  try {
    quote = quoteArtistForVenue(artist, { city, quantity: 1 });
  } catch {
    throw new ApiError(400, "This artist has not set a price yet");
  }

  const totalPaid = effectiveTotalPaidInr(booking);
  const { priceDiffInr, priceTag } = priceDiffTag(quote.totalRateInr, totalPaid);
  if (priceTag !== "pay_difference" || priceDiffInr < 1) {
    throw new ApiError(400, "No price difference payment is required for this artist");
  }

  const rzp = getRazorpayClient();
  const order = (await rzp.orders.create({
    amount: inrToPaise(priceDiffInr),
    currency: "INR",
    receipt: `diff_${booking.id.slice(0, 8)}_${Date.now()}`.slice(0, 40),
    notes: {
      bookingId: booking.id,
      reason: "reassignment_price_difference",
      targetArtistId: artist.id,
    },
  })) as { id: string };

  await bookingService.updateBookingFields(booking.id, {
    supplementaryOrderId: String(order.id),
    supplementaryAmountInr: priceDiffInr,
    pendingReassignArtistId: artist.id,
  });

  sendSuccess(res, {
    bookingId: booking.id,
    orderId: String(order.id),
    amountInr: priceDiffInr,
    amountPaise: inrToPaise(priceDiffInr),
    currency: "INR",
    keyId: razorpayKeyId(),
    targetArtistProfileId: artist.id,
    totalRateInr: quote.totalRateInr,
  });
}

/** POST /bookings/:id/reassign/verify-difference */
export async function verifyReassignDifference(req: Request, res: Response) {
  const orderId = String(req.body.razorpayOrderId ?? req.body.orderId ?? "").trim();
  const paymentId = String(req.body.razorpayPaymentId ?? req.body.paymentId ?? "").trim();
  const signature = String(req.body.razorpaySignature ?? req.body.signature ?? "").trim();
  if (!orderId || !paymentId || !signature) {
    throw new ApiError(400, "orderId, paymentId and signature are required");
  }

  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  assertPatronSelfServe(booking, req.user!.id);

  if (!booking.supplementaryOrderId || booking.supplementaryOrderId !== orderId) {
    throw new ApiError(400, "Supplementary order does not match this booking");
  }
  if (!booking.pendingReassignArtistId) {
    throw new ApiError(400, "No pending reassignment artist on this booking");
  }

  const ok = verifyPaymentSignature({ orderId, paymentId, signature });
  if (!ok) throw new ApiError(400, "Invalid payment signature");

  const artist = await artistService.findProfileById(booking.pendingReassignArtistId);
  if (!artist) throw new ApiError(404, "Target artist not found");

  const diff = booking.supplementaryAmountInr || 0;
  const totalPaid = effectiveTotalPaidInr(booking) + diff;
  const originalArtistId = booking.originalArtistProfileId || booking.artistProfileId;

  const city =
    booking.customer.customerProfile?.location?.trim() ||
    booking.artist.baseCity?.trim() ||
    "";
  let quote;
  try {
    quote = quoteArtistForVenue(artist, { city, quantity: 1 });
  } catch {
    quote = { totalRateInr: totalPaid };
  }

  const updated = await bookingService.updateBookingFields(booking.id, {
    artist: { connect: { id: artist.id } },
    status: BOOKING_STATUS.PENDING,
    amountInr: quote.totalRateInr,
    totalPaidInr: totalPaid,
    supplementaryPaymentId: paymentId,
    originalArtistProfileId: originalArtistId,
    reassignmentCount: { increment: 1 },
    reassignedAt: new Date(),
    pendingReassignArtistId: null,
  });

  void bookingNotify.notifyArtistBookingPaid(updated.id);

  sendSuccess(res, {
    success: true,
    booking: toBookingDto(updated, "customer"),
  });
}

type BookingRecord = NonNullable<Awaited<ReturnType<typeof bookingService.findBookingById>>>;

async function executeFullCancellationRefund(
  booking: BookingRecord,
  allowedStatuses: BookingStatusValue[],
  noteReason: string,
) {
  const amountInr = effectiveTotalPaidInr(booking);
  if (amountInr <= 0) {
    throw new ApiError(400, "No remaining balance to refund on this booking");
  }
  if (!booking.razorpayPaymentId) {
    throw new ApiError(400, "No Razorpay payment on this booking");
  }

  // Optimistic lock: only first caller proceeds
  const claimed = await prisma.booking.updateMany({
    where: {
      id: booking.id,
      refundStatus: { in: [REFUND_STATUS.NONE, REFUND_STATUS.PARTIAL_REFUNDED, REFUND_STATUS.FAILED] },
      status: { in: allowedStatuses },
    },
    data: {
      refundError: "processing",
    },
  });
  if (claimed.count === 0) {
    throw new ApiError(409, "Refund already in progress or completed");
  }

  let refundId: string;
  try {
    if (booking.supplementaryPaymentId && (booking.supplementaryAmountInr ?? 0) > 0) {
      const suppAmount = booking.supplementaryAmountInr!;
      await paymentService.executeInstantRazorpayRefund({
        razorpayPaymentId: booking.supplementaryPaymentId,
        amountInr: suppAmount,
        notes: {
          bookingId: booking.id,
          reason: `${noteReason}_supplementary`,
        },
      });
      const baseRefundAmount = amountInr - suppAmount;
      if (baseRefundAmount > 0) {
        const refund = await paymentService.executeInstantRazorpayRefund({
          razorpayPaymentId: booking.razorpayPaymentId,
          amountInr: baseRefundAmount,
          notes: {
            bookingId: booking.id,
            reason: noteReason,
          },
        });
        refundId = refund.id;
      } else {
        refundId = booking.supplementaryPaymentId;
      }
    } else {
      const refund = await paymentService.executeInstantRazorpayRefund({
        razorpayPaymentId: booking.razorpayPaymentId,
        amountInr,
        notes: {
          bookingId: booking.id,
          reason: noteReason,
        },
      });
      refundId = refund.id;
    }
  } catch (err) {
    await bookingService.updateBookingFields(booking.id, {
      refundStatus:
        booking.refundStatus === REFUND_STATUS.PARTIAL_REFUNDED
          ? REFUND_STATUS.PARTIAL_REFUNDED
          : REFUND_STATUS.FAILED,
      refundError: err instanceof ApiError ? err.message : "Razorpay refund failed",
    });
    throw err;
  }

  const cumulativeRefund = (booking.refundAmountInr || 0) + amountInr;
  const allRefundIds = booking.refundRazorpayId
    ? `${booking.refundRazorpayId}, ${refundId}`
    : refundId;

  const updated = await bookingService.updateBookingFields(booking.id, {
    status: BOOKING_STATUS.CANCELLED,
    refundStatus: REFUND_STATUS.REFUNDED,
    refundAmountInr: cumulativeRefund,
    totalPaidInr: 0,
    amountInr: 0,
    refundRazorpayId: allRefundIds,
    refundProcessedAt: new Date(),
    refundError: null,
    pendingReassignArtistId: null,
    supplementaryOrderId: null,
    supplementaryPaymentId: null,
    supplementaryAmountInr: 0,
  });

  return { refundId, amountInr, updated };
}

/** POST /bookings/:id/instant-refund */
export async function instantRefund(req: Request, res: Response) {
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  assertPatronSelfServe(booking, req.user!.id);

  const { refundId, amountInr, updated } = await executeFullCancellationRefund(
    booking,
    [BOOKING_STATUS.ARTIST_UNAVAILABLE, BOOKING_STATUS.REJECTED],
    "patron_instant_cancellation",
  );

  sendSuccess(res, {
    success: true,
    refundId,
    amountInr,
    booking: toBookingDto(updated, "customer"),
  });
}

/** POST /bookings/:id/cancel — Patron cancels a pre-arrival booking (with Razorpay refund if paid). */
export async function cancelBooking(req: Request, res: Response) {
  const booking = await bookingService.findBookingById(String(req.params.id));
  if (!booking) throw new ApiError(404, "Booking not found");
  if (booking.customerUserId !== req.user!.id) {
    throw new ApiError(403, "You do not have access to this booking");
  }

  if (booking.status === BOOKING_STATUS.CANCELLED) {
    sendSuccess(res, {
      success: true,
      alreadyCancelled: true,
      booking: toBookingDto(booking, "customer"),
    });
    return;
  }

  const cancellable: BookingStatusValue[] = [
    BOOKING_STATUS.PENDING,
    BOOKING_STATUS.ACCEPTED,
    BOOKING_STATUS.REJECTED,
    BOOKING_STATUS.ARTIST_UNAVAILABLE,
  ];
  if (!cancellable.includes(booking.status as BookingStatusValue)) {
    throw new ApiError(
      409,
      "Bookings cannot be cancelled after the artist has arrived or completed the event.",
    );
  }

  const paidAmount =
    booking.paymentStatus === PAYMENT_STATUS.PAID ? effectiveTotalPaidInr(booking) : 0;

  if (paidAmount > 0 && booking.razorpayPaymentId) {
    const claimed = await prisma.booking.updateMany({
      where: {
        id: booking.id,
        refundStatus: {
          in: [
            REFUND_STATUS.NONE,
            REFUND_STATUS.PARTIAL_REFUNDED,
            REFUND_STATUS.FAILED,
          ],
        },
        status: { in: cancellable },
      },
      data: { refundError: "processing" },
    });
    if (claimed.count === 0) {
      throw new ApiError(409, "Cancellation or refund already in progress");
    }

    let refundId: string;
    try {
      if (booking.supplementaryPaymentId && (booking.supplementaryAmountInr ?? 0) > 0) {
        const suppAmount = booking.supplementaryAmountInr!;
        await paymentService.executeInstantRazorpayRefund({
          razorpayPaymentId: booking.supplementaryPaymentId,
          amountInr: suppAmount,
          notes: { bookingId: booking.id, reason: "patron_booking_cancel_supplementary" },
        });
        const baseRefund = paidAmount - suppAmount;
        if (baseRefund > 0) {
          const r = await paymentService.executeInstantRazorpayRefund({
            razorpayPaymentId: booking.razorpayPaymentId,
            amountInr: baseRefund,
            notes: { bookingId: booking.id, reason: "patron_booking_cancel" },
          });
          refundId = r.id;
        } else {
          refundId = booking.supplementaryPaymentId;
        }
      } else {
        const r = await paymentService.executeInstantRazorpayRefund({
          razorpayPaymentId: booking.razorpayPaymentId,
          amountInr: paidAmount,
          notes: { bookingId: booking.id, reason: "patron_booking_cancel" },
        });
        refundId = r.id;
      }
    } catch (err) {
      await bookingService.updateBookingFields(booking.id, {
        refundStatus:
          booking.refundStatus === REFUND_STATUS.PARTIAL_REFUNDED
            ? REFUND_STATUS.PARTIAL_REFUNDED
            : REFUND_STATUS.FAILED,
        refundError: err instanceof ApiError ? err.message : "Razorpay refund failed",
      });
      throw err;
    }

    const updated = await bookingService.updateBookingFields(booking.id, {
      status: BOOKING_STATUS.CANCELLED,
      refundStatus: REFUND_STATUS.REFUNDED,
      refundAmountInr: (booking.refundAmountInr || 0) + paidAmount,
      totalPaidInr: 0,
      amountInr: 0,
      refundRazorpayId: booking.refundRazorpayId
        ? `${booking.refundRazorpayId}, ${refundId}`
        : refundId,
      refundProcessedAt: new Date(),
      refundError: null,
      pendingReassignArtistId: null,
      supplementaryOrderId: null,
      supplementaryPaymentId: null,
      supplementaryAmountInr: 0,
    });

    sendSuccess(res, {
      success: true,
      refundId,
      amountInr: paidAmount,
      message: "Booking cancelled and refund initiated.",
      booking: toBookingDto(updated, "customer"),
    });
    return;
  }

  const updated = await bookingService.updateBookingStatus(
    booking.id,
    BOOKING_STATUS.CANCELLED,
  );
  sendSuccess(res, {
    success: true,
    message: "Booking cancelled.",
    booking: toBookingDto(updated, "customer"),
  });
}
