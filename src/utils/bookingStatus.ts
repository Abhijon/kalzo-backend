export const BOOKING_STATUS = {
  PENDING: "pending",
  ACCEPTED: "accepted",
  REJECTED: "rejected",
  ARTIST_UNAVAILABLE: "artist_unavailable",
  ARRIVED: "arrived",
  ARRIVAL_CONFIRMED: "arrival_confirmed",
  PERFORMING: "performing",
  FINISHED: "finished",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
} as const;

export type BookingStatusValue = (typeof BOOKING_STATUS)[keyof typeof BOOKING_STATUS];

/** All Prisma BookingStatus enum values, in display order. */
export const BOOKING_STATUSES: BookingStatusValue[] = Object.values(BOOKING_STATUS);

/** Statuses that exclusively lock an artist calendar date. */
export const DATE_LOCK_STATUSES: BookingStatusValue[] = [
  BOOKING_STATUS.ACCEPTED,
  BOOKING_STATUS.ARRIVED,
  BOOKING_STATUS.ARRIVAL_CONFIRMED,
  BOOKING_STATUS.PERFORMING,
  BOOKING_STATUS.FINISHED,
];

/**
 * Direct artist status patches only.
 * OTP verify, venue-video, reassign, and instant-refund use dedicated endpoints.
 */
const ALLOWED: Record<BookingStatusValue, BookingStatusValue[]> = {
  pending: ["accepted", "rejected"],
  accepted: ["arrived", "rejected"],
  rejected: [],
  artist_unavailable: [],
  arrived: [],
  arrival_confirmed: [],
  performing: ["finished"],
  finished: [],
  completed: [],
  cancelled: [],
};

export function canTransition(from: BookingStatusValue, to: BookingStatusValue): boolean {
  return ALLOWED[from]?.includes(to) ?? false;
}

export const OTP_MAX_ATTEMPTS = 5;

export const REFUND_STATUS = {
  NONE: "none",
  PARTIAL_REFUNDED: "partial_refunded",
  REFUNDED: "refunded",
  FAILED: "failed",
} as const;

export type RefundStatusValue = (typeof REFUND_STATUS)[keyof typeof REFUND_STATUS];
