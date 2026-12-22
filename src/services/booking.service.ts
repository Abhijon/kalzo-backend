import type { BookingStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { newBookingCodes } from "../utils/bookingCodes";
import {
  cityTierWhere,
  stateTierWhere,
  type ArtistSortOption,
  type LocationTier,
} from "./artist.service";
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
  eventTime: true,
  address: true,
  guests: true,
  note: true,
  amountInr: true,
  platformFeeInr: true,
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
  eventTime?: string | null;
  address: string;
  guests?: string | null;
  note?: string | null;
  amountInr?: number;
  platformFeeInr?: number;
};

export function createBooking(data: BookingCreateInput) {
  return prisma.booking.create({
    data: {
      customerUserId: data.customerUserId,
      artistProfileId: data.artistProfileId,
      eventDate: data.eventDate,
      eventTime: data.eventTime ?? null,
      address: data.address,
      guests: data.guests ?? null,
      note: data.note ?? null,
      amountInr: data.amountInr ?? 0,
      platformFeeInr: data.platformFeeInr ?? 0,
      status: "pending",
    },
    select: bookingSelect,
  });
}

export async function findBookingById(id: string) {
  const booking = await prisma.booking.findUnique({ where: { id }, select: bookingSelect });
  if (!booking) return null;

  // Auto-reconcile date-lock if pending + paid but artist already locked by another accepted booking
  if (booking.status === "pending" && booking.paymentStatus === PAYMENT_STATUS.PAID) {
    const blocking = await countBlockingBookingsForDate(
      booking.artistProfileId,
      booking.eventDate,
      booking.id,
    );
    if (blocking > 0) {
      return prisma.booking.update({
        where: { id: booking.id },
        data: { status: BOOKING_STATUS.ARTIST_UNAVAILABLE },
        select: bookingSelect,
      });
    }
  }

  return booking;
}

export async function listCustomerBookings(
  customerUserId: string,
  opts: { limit: number; offset: number; status?: BookingStatus; q?: string },
) {
  const term = opts.q?.trim();
  const where: Prisma.BookingWhereInput = {
    customerUserId,
    ...(opts.status ? { status: opts.status } : {}),
    ...(term
      ? {
          OR: [
            { address: { contains: term, mode: "insensitive" } },
            { artist: { stageName: { contains: term, mode: "insensitive" } } },
            { artist: { baseCity: { contains: term, mode: "insensitive" } } },
            { artist: { discipline: { contains: term, mode: "insensitive" } } },
          ],
        }
      : {}),
  };
  const [rawBookings, totalCount] = await Promise.all([
    prisma.booking.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: bookingSelect,
    }),
    prisma.booking.count({ where }),
  ]);

  // Self-heal any pending paid bookings whose artist+date was locked by another booking
  const bookings = await Promise.all(
    rawBookings.map(async (b) => {
      if (b.status === "pending" && b.paymentStatus === PAYMENT_STATUS.PAID) {
        const blocking = await countBlockingBookingsForDate(
          b.artistProfileId,
          b.eventDate,
          b.id,
        );
        if (blocking > 0) {
          await prisma.booking.update({
            where: { id: b.id },
            data: { status: BOOKING_STATUS.ARTIST_UNAVAILABLE },
          });
          return { ...b, status: BOOKING_STATUS.ARTIST_UNAVAILABLE };
        }
      }
      return b;
    }),
  );

  return { bookings, totalCount };
}

/** Artist inbox: only paid bookings (unpaid / order-created stay customer-only). */
export async function listArtistBookings(
  artistProfileId: string,
  opts: { limit: number; offset: number; status?: BookingStatus; q?: string },
) {
  const term = opts.q?.trim();
  const where: Prisma.BookingWhereInput = {
    artistProfileId,
    paymentStatus: PAYMENT_STATUS.PAID,
    ...(opts.status ? { status: opts.status } : {}),
    ...(term
      ? {
          OR: [
            { address: { contains: term, mode: "insensitive" } },
            {
              customer: {
                customerProfile: {
                  fullName: { contains: term, mode: "insensitive" },
                },
              },
            },
            {
              customer: {
                customerProfile: {
                  location: { contains: term, mode: "insensitive" },
                },
              },
            },
          ],
        }
      : {}),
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

/** Admin: every booking across all customers/artists (newest first). */
export async function listAllBookings(opts: { limit: number; offset: number }) {
  const [bookings, totalCount] = await Promise.all([
    prisma.booking.findMany({
      orderBy: { createdAt: "desc" },
      skip: opts.offset,
      take: opts.limit,
      select: bookingSelect,
    }),
    prisma.booking.count(),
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

export function venueCityFromBooking(booking: {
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

export type AlternativeFilters = {
  q?: string;
  discipline?: string;
  city?: string;
  state?: string;
  tier?: LocationTier;
  minRate?: number;
  maxRate?: number;
  minRating?: number;
  sort?: ArtistSortOption;
};

export async function findAlternativeArtists(
  bookingId: string,
  filters?: AlternativeFilters,
) {
  const booking = await findBookingById(bookingId);
  if (!booking) return null;

  const charge =
    booking.amountInr + (booking.platformFeeInr ?? 0);
  let totalPaid = booking.totalPaidInr > 0 ? booking.totalPaidInr : charge;
  if (
    (booking.platformFeeInr ?? 0) > 0 &&
    totalPaid === booking.amountInr &&
    (booking.refundStatus ?? "none") === "none"
  ) {
    totalPaid = charge;
  }
  const venueCity = venueCityFromBooking(booking);
  const weekday = weekdayFromDate(booking.eventDate);
  const originalDiscipline = (booking.artist.discipline || "").trim();
  const originalSubcategory = (booking.artist.subcategory || "").trim();
  const filterCity = filters?.city?.trim() || undefined;
  const filterState = filters?.state?.trim() || undefined;
  const filterTier: LocationTier = filters?.tier ?? "all";

  const baseAnd: Prisma.ArtistProfileWhereInput[] = [
    { id: { not: booking.artistProfileId } },
    { user: { deletedAt: null } },
    { verificationStatus: VERIFICATION_STATUS.VERIFIED },
    {
      availabilityWeekdays: {
        some: { weekday, isActive: true },
      },
    },
  ];
  if (filterCity) {
    baseAnd.push(cityTierWhere(filterCity, filterTier));
  } else if (filterState) {
    baseAnd.push(stateTierWhere(filterState, filterTier));
  }
  if (filters?.minRate != null || filters?.maxRate != null) {
    baseAnd.push({
      rateInr: {
        ...(filters.minRate != null ? { gte: filters.minRate } : {}),
        ...(filters.maxRate != null ? { lte: filters.maxRate } : {}),
      },
    });
  }
  if (filters?.minRating != null) {
    baseAnd.push({ avgRating: { gte: filters.minRating } });
  }

  // Fetch open candidates matching Discovery filters + catalog art forms
  const [candidates, catalogArtForms] = await Promise.all([
    prisma.artistProfile.findMany({
      where: { AND: baseAnd },
      orderBy: [{ avgRating: "desc" }, { reviewCount: "desc" }, { updatedAt: "desc" }],
      select: {
        id: true,
        stageName: true,
        discipline: true,
        subcategory: true,
        bio: true,
        avgRating: true,
        reviewCount: true,
        photoPath: true,
        rateInr: true,
        pricingUnit: true,
        travelSetting: true,
        travelChargeInr: true,
        stayChargeInr: true,
        cityRates: true,
        baseCity: true,
        currentCity: true,
        preferredCities: true,
        updatedAt: true,
        user: { select: { id: true, email: true } },
      },
      take: 120,
    }),
    prisma.artForm.findMany({
      orderBy: { sortOrder: "asc" },
      select: { type: true },
    }),
  ]);

  const rawAlternatives = [];
  for (const artist of candidates) {
    const blocking = await countBlockingBookingsForDate(artist.id, booking.eventDate);
    if (blocking > 0) continue;
    try {
      const quote = quoteArtistForVenue(artist, { city: venueCity, quantity: 1 });
      const { priceDiffInr, priceTag } = priceDiffTag(quote.totalRateInr, totalPaid);
      const isSameArt = Boolean(
        originalDiscipline &&
          artist.discipline &&
          artist.discipline.toLowerCase() === originalDiscipline.toLowerCase(),
      );
      const candidateSub = (artist.subcategory || "").trim();
      const isSameGenre = Boolean(
        isSameArt &&
          originalSubcategory &&
          candidateSub &&
          candidateSub.toLowerCase() === originalSubcategory.toLowerCase(),
      );
      rawAlternatives.push({
        artistProfileId: artist.id,
        stageName: artist.stageName,
        discipline: artist.discipline,
        subcategory: artist.subcategory,
        bio: artist.bio,
        avgRating: artist.avgRating ?? 0,
        reviewCount: artist.reviewCount ?? 0,
        baseCity: artist.baseCity,
        currentCity: artist.currentCity,
        preferredCities: artist.preferredCities,
        updatedAtMs: artist.updatedAt.getTime(),
        photoPath: artist.photoPath,
        rateInr: quote.rate,
        travelInr: quote.travel,
        stayInr: quote.stay,
        feeInr: quote.fee,
        totalRateInr: quote.totalRateInr,
        priceDiffInr,
        priceTag,
        isSameArt,
        isSameGenre,
      });
    } catch {
      // skip unpriced artists
    }
  }

  // Filter by search query q (matches Discovery fields)
  let filtered = rawAlternatives;
  const q = (filters?.q || "").trim().toLowerCase();
  if (q) {
    filtered = filtered.filter((a) => {
      const name = (a.stageName || "").toLowerCase();
      const disc = (a.discipline || "").toLowerCase();
      const sub = (a.subcategory || "").toLowerCase();
      const bio = (a.bio || "").toLowerCase();
      const bCity = (a.baseCity || "").toLowerCase();
      const cCity = (a.currentCity || "").toLowerCase();
      const prefMatch = a.preferredCities.some((pc) => pc.toLowerCase().includes(q));
      return (
        name.includes(q) ||
        disc.includes(q) ||
        sub.includes(q) ||
        bio.includes(q) ||
        bCity.includes(q) ||
        cCity.includes(q) ||
        prefMatch
      );
    });
  }

  const sameArtCount = rawAlternatives.filter((a) => a.isSameArt).length;
  const sameGenreCount = rawAlternatives.filter((a) => a.isSameGenre).length;
  let fallbackToAll = false;

  // Filter by discipline if specified and not "all"
  const discFilter = (filters?.discipline || "").trim().toLowerCase();
  if (discFilter && discFilter !== "all") {
    if (discFilter === "same_genre") {
      if (sameGenreCount > 0) {
        filtered = filtered.filter((a) => a.isSameGenre);
      } else if (sameArtCount > 0) {
        filtered = filtered.filter((a) => a.isSameArt);
        fallbackToAll = true;
      } else {
        fallbackToAll = true;
      }
    } else if (discFilter === "same_art") {
      if (sameArtCount > 0) {
        filtered = filtered.filter((a) => a.isSameArt);
      } else {
        fallbackToAll = true;
      }
    } else {
      filtered = filtered.filter((a) => (a.discipline || "").toLowerCase() === discFilter);
    }
  }

  // Sort using Discovery options (`latest`, `rate_asc`, `rate_desc`, `rating_desc`, `name_asc`),
  // or default Same genre -> same craft -> price asc when no explicit sort is chosen.
  const sortOpt = filters?.sort;
  filtered.sort((a, b) => {
    switch (sortOpt) {
      case "rate_asc":
        return a.totalRateInr - b.totalRateInr;
      case "rate_desc":
        return b.totalRateInr - a.totalRateInr;
      case "rating_desc":
        if ((b.avgRating ?? 0) !== (a.avgRating ?? 0)) {
          return (b.avgRating ?? 0) - (a.avgRating ?? 0);
        }
        return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
      case "name_asc":
        return (a.stageName || "").localeCompare(b.stageName || "");
      case "latest":
        return b.updatedAtMs - a.updatedAtMs;
      default:
        if (a.isSameGenre !== b.isSameGenre) return a.isSameGenre ? -1 : 1;
        if (a.isSameArt !== b.isSameArt) return a.isSameArt ? -1 : 1;
        return a.totalRateInr - b.totalRateInr;
    }
  });

  const availableDisciplines = Array.from(
    new Set(rawAlternatives.map((a) => a.discipline).filter(Boolean) as string[]),
  );

  return {
    booking,
    totalPaidInr: totalPaid,
    venueCity,
    originalDiscipline,
    originalSubcategory,
    sameArtCount,
    sameGenreCount,
    fallbackToAll,
    totalCount: rawAlternatives.length,
    availableDisciplines,
    catalogDisciplines: catalogArtForms.map((af) => af.type),
    alternatives: filtered.map(({ bio: _b, preferredCities: _p, updatedAtMs: _u, ...rest }) => rest),
  };
}

export { REFUND_STATUS, BOOKING_STATUS, PAYMENT_STATUS };
