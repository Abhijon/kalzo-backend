import { publicUrl } from "../services/media.service";
import { expectedBookingOtp } from "./bookingCodes";
import { BOOKING_STATUS } from "./bookingStatus";
import { formatDateOnly, weekdayFromDate, weekdayName } from "./weekdays";

type BookingRow = {
  id: string;
  customerUserId: string;
  artistProfileId: string;
  eventDate: Date;
  eventTime?: string | null;
  address: string;
  guests: string | null;
  note: string | null;
  amountInr: number;
  platformFeeInr?: number;
  status: string;
  paymentStatus: string;
  paymentIdempotencyKey?: string | null;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  paidAt?: Date | null;
  originalArtistProfileId?: string | null;
  reassignedFromBookingId?: string | null;
  reassignmentCount?: number;
  reassignedAt?: Date | null;
  totalPaidInr?: number;
  supplementaryOrderId?: string | null;
  supplementaryPaymentId?: string | null;
  supplementaryAmountInr?: number;
  excessAmountInr?: number;
  pendingReassignArtistId?: string | null;
  refundStatus?: string;
  refundAmountInr?: number;
  refundRazorpayId?: string | null;
  refundProcessedAt?: Date | null;
  refundError?: string | null;
  arrivalCode?: string | null;
  closingCode?: string | null;
  arrivalAttempts?: number;
  closingAttempts?: number;
  venueVideoPath?: string | null;
  payoutStatus?: string;
  createdAt: Date;
  updatedAt: Date;
  review?: {
    id: string;
    rating: number;
    body: string;
    tags: string[];
    createdAt: Date;
  } | null;
  artist: {
    id: string;
    stageName: string | null;
    discipline: string | null;
    subcategory: string | null;
    photoPath: string | null;
    rateInr: number | null;
    baseCity: string | null;
    user: { id: string; email: string };
  };
  customer: {
    id: string;
    email: string;
    customerProfile: {
      fullName: string;
      mobileNumber: string;
      location: string;
    } | null;
  };
};

export type BookingDtoAudience = "customer" | "artist" | "admin";

/** Which OTP the patron may see right now. */
export function codeRevealForStatus(status: string): "none" | "arrival" | "closing" {
  if (status === BOOKING_STATUS.ARRIVED) return "arrival";
  if (status === BOOKING_STATUS.FINISHED) return "closing";
  return "none";
}

/** Patron charge / paid total — never drop platform fee when refund is none. */
export function effectiveTotalPaidInr(row: {
  amountInr: number;
  platformFeeInr?: number | null;
  totalPaidInr?: number | null;
  refundStatus?: string | null;
}) {
  const platformFeeInr = row.platformFeeInr ?? 0;
  const chargeInr = row.amountInr + platformFeeInr;
  let totalPaidInr =
    row.totalPaidInr && row.totalPaidInr > 0 ? row.totalPaidInr : chargeInr;
  if (
    (row.refundStatus ?? "none") === "none" &&
    platformFeeInr > 0 &&
    totalPaidInr === row.amountInr
  ) {
    totalPaidInr = chargeInr;
  }
  return totalPaidInr;
}

export function toBookingDto(row: BookingRow, audience: BookingDtoAudience = "customer") {
  const weekday = weekdayFromDate(row.eventDate);
  const reveal = codeRevealForStatus(row.status);
  const isCustomer = audience === "customer" || audience === "admin";
  const platformFeeInr = row.platformFeeInr ?? 0;
  const chargeInr = row.amountInr + platformFeeInr;
  const totalPaidInr = effectiveTotalPaidInr(row);

  return {
    id: row.id,
    customerUserId: row.customerUserId,
    artistProfileId: row.artistProfileId,
    eventDate: formatDateOnly(row.eventDate),
    eventTime: row.eventTime ?? null,
    weekday,
    day: weekdayName(weekday),
    address: row.address,
    guests: row.guests,
    note: row.note,
    amountInr: row.amountInr,
    platformFeeInr,
    customerPaysInr: chargeInr,
    totalPaidInr,
    status: row.status,
    paymentStatus: row.paymentStatus,
    razorpayOrderId: row.razorpayOrderId ?? null,
    razorpayPaymentId: row.razorpayPaymentId ?? null,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    originalArtistProfileId: row.originalArtistProfileId ?? null,
    reassignmentCount: row.reassignmentCount ?? 0,
    reassignedAt: row.reassignedAt ? row.reassignedAt.toISOString() : null,
    supplementaryAmountInr: row.supplementaryAmountInr ?? 0,
    excessAmountInr: row.excessAmountInr ?? 0,
    refundStatus: row.refundStatus ?? "none",
    refundAmountInr: row.refundAmountInr ?? 0,
    refundRazorpayId: row.refundRazorpayId ?? null,
    refundProcessedAt: row.refundProcessedAt ? row.refundProcessedAt.toISOString() : null,
    refundError: row.refundError ?? null,
    payoutStatus: row.payoutStatus ?? "not_applicable",
    hasVenueVideo: Boolean(row.venueVideoPath),
    venueVideoUrl:
      audience !== "customer" && row.venueVideoPath
        ? publicUrl(row.venueVideoPath)
        : null,
    codeReveal: isCustomer ? reveal : "none",
    arrivalCode:
      isCustomer && reveal === "arrival"
        ? expectedBookingOtp(row.arrivalCode)
        : null,
    closingCode:
      isCustomer && reveal === "closing"
        ? expectedBookingOtp(row.closingCode)
        : null,
    review: row.review
      ? {
          id: row.review.id,
          rating: row.review.rating,
          body: row.review.body,
          tags: row.review.tags ?? [],
          createdAt: row.review.createdAt.toISOString(),
          canEdit: Date.now() - row.review.createdAt.getTime() <= 15 * 24 * 60 * 60 * 1000,
          editDeadlineAt: new Date(
            row.review.createdAt.getTime() + 15 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        }
      : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    artist: {
      id: row.artist.id,
      stageName: row.artist.stageName,
      discipline: row.artist.discipline,
      subcategory: row.artist.subcategory,
      rateInr: row.artist.rateInr,
      baseCity: row.artist.baseCity,
      photoUrl: row.artist.photoPath ? publicUrl(row.artist.photoPath) : null,
      email: row.artist.user.email,
    },
    customer: {
      id: row.customer.id,
      email: row.customer.email,
      fullName: row.customer.customerProfile?.fullName ?? null,
      mobileNumber: row.customer.customerProfile?.mobileNumber ?? null,
      location: row.customer.customerProfile?.location ?? null,
    },
  };
}
