import type { Prisma, WalletWithdrawStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../utils/apiError";
import { advanceInr, balanceInr } from "../utils/walletMoney";

const walletSelect = {
  id: true,
  artistProfileId: true,
  availableInr: true,
  totalEarnedInr: true,
  totalWithdrawnInr: true,
  pendingWithdrawInr: true,
  updatedAt: true,
} satisfies Prisma.ArtistWalletSelect;

const earningSelect = {
  id: true,
  artistProfileId: true,
  bookingId: true,
  customerUserId: true,
  customerName: true,
  eventDate: true,
  bookingAmountInr: true,
  platformFeeInr: true,
  advanceInr: true,
  balanceInr: true,
  creditedInr: true,
  advanceCreditedAt: true,
  balanceCreditedAt: true,
  createdAt: true,
  updatedAt: true,
  artist: { select: { id: true, stageName: true } },
} satisfies Prisma.ArtistWalletEarningSelect;

const withdrawSelect = {
  id: true,
  artistProfileId: true,
  amountInr: true,
  status: true,
  adminRemark: true,
  reviewedByUserId: true,
  reviewedAt: true,
  paidAt: true,
  createdAt: true,
  updatedAt: true,
  artist: {
    select: {
      id: true,
      stageName: true,
      bankAccountHolder: true,
      bankName: true,
      bankAccountNumber: true,
      bankIfsc: true,
      user: { select: { id: true, email: true } },
    },
  },
} satisfies Prisma.WalletWithdrawRequestSelect;

async function ensureWallet(
  tx: Prisma.TransactionClient,
  artistProfileId: string,
) {
  const existing = await tx.artistWallet.findUnique({
    where: { artistProfileId },
    select: walletSelect,
  });
  if (existing) return existing;
  return tx.artistWallet.create({
    data: { artistProfileId },
    select: walletSelect,
  });
}

function customerDisplayName(booking: {
  customer?: {
    email?: string | null;
    customerProfile?: { fullName?: string | null } | null;
  } | null;
}): string {
  const name = booking.customer?.customerProfile?.fullName?.trim();
  if (name) return name;
  return booking.customer?.email?.trim() || "Customer";
}

/**
 * Credit 25% advance when artist accepts a paid booking.
 * One earning row per booking; idempotent if already credited.
 */
export async function creditAdvanceForBooking(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        artistProfileId: true,
        customerUserId: true,
        eventDate: true,
        amountInr: true,
        platformFeeInr: true,
        paymentStatus: true,
        status: true,
        customer: {
          select: {
            email: true,
            customerProfile: { select: { fullName: true } },
          },
        },
      },
    });
    if (!booking) throw new ApiError(404, "Booking not found");
    if (booking.paymentStatus !== "paid") {
      throw new ApiError(400, "Booking must be paid before wallet credit");
    }
    if (booking.amountInr < 1) return null;

    const existing = await tx.artistWalletEarning.findUnique({
      where: { bookingId },
      select: earningSelect,
    });
    if (existing?.advanceCreditedAt) return existing;

    const adv = advanceInr(booking.amountInr);
    const bal = balanceInr(booking.amountInr);
    const name = customerDisplayName(booking);

    const earning = existing
      ? await tx.artistWalletEarning.update({
          where: { bookingId },
          data: {
            advanceCreditedAt: new Date(),
            creditedInr: adv,
            customerName: name,
            bookingAmountInr: booking.amountInr,
            platformFeeInr: booking.platformFeeInr,
            advanceInr: adv,
            balanceInr: bal,
          },
          select: earningSelect,
        })
      : await tx.artistWalletEarning.create({
          data: {
            artistProfileId: booking.artistProfileId,
            bookingId: booking.id,
            customerUserId: booking.customerUserId,
            customerName: name,
            eventDate: booking.eventDate,
            bookingAmountInr: booking.amountInr,
            platformFeeInr: booking.platformFeeInr,
            advanceInr: adv,
            balanceInr: bal,
            creditedInr: adv,
            advanceCreditedAt: new Date(),
          },
          select: earningSelect,
        });

    const wallet = await ensureWallet(tx, booking.artistProfileId);
    await tx.artistWallet.update({
      where: { id: wallet.id },
      data: {
        availableInr: { increment: adv },
        totalEarnedInr: { increment: adv },
      },
    });

    return earning;
  });
}

/**
 * Reverse any previously credited wallet advance if an accepted booking is
 * cancelled before arrival (clamped so balances never turn negative).
 */
export async function reverseAdvanceForBooking(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const earning = await tx.artistWalletEarning.findUnique({
      where: { bookingId },
      select: earningSelect,
    });
    if (!earning || earning.creditedInr <= 0 || earning.balanceCreditedAt) {
      return null;
    }

    const clawback = earning.creditedInr;
    const wallet = await ensureWallet(tx, earning.artistProfileId);
    const nextAvail = Math.max(0, wallet.availableInr - clawback);
    const nextEarned = Math.max(0, wallet.totalEarnedInr - clawback);

    await tx.artistWallet.update({
      where: { id: wallet.id },
      data: {
        availableInr: nextAvail,
        totalEarnedInr: nextEarned,
      },
    });

    await tx.artistWalletEarning.update({
      where: { bookingId },
      data: {
        creditedInr: 0,
        advanceCreditedAt: null,
      },
    });

    return clawback;
  });
}

/**
 * Credit remaining 75% when booking completes (closing OTP).
 * Updates the same earning row — never creates a second history entry.
 */
export async function creditBalanceForBooking(bookingId: string) {
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        artistProfileId: true,
        customerUserId: true,
        eventDate: true,
        amountInr: true,
        platformFeeInr: true,
        paymentStatus: true,
        customer: {
          select: {
            email: true,
            customerProfile: { select: { fullName: true } },
          },
        },
      },
    });
    if (!booking) throw new ApiError(404, "Booking not found");
    if (booking.paymentStatus !== "paid") {
      throw new ApiError(400, "Booking must be paid before wallet credit");
    }
    if (booking.amountInr < 1) return null;

    const adv = advanceInr(booking.amountInr);
    const bal = balanceInr(booking.amountInr);
    const name = customerDisplayName(booking);

    let earning = await tx.artistWalletEarning.findUnique({
      where: { bookingId },
      select: earningSelect,
    });

    if (earning?.balanceCreditedAt) return earning;

    if (!earning) {
      // Accept was skipped somehow — create full row then credit both.
      earning = await tx.artistWalletEarning.create({
        data: {
          artistProfileId: booking.artistProfileId,
          bookingId: booking.id,
          customerUserId: booking.customerUserId,
          customerName: name,
          eventDate: booking.eventDate,
          bookingAmountInr: booking.amountInr,
          platformFeeInr: booking.platformFeeInr,
          advanceInr: adv,
          balanceInr: bal,
          creditedInr: 0,
        },
        select: earningSelect,
      });
    }

    let creditNow = bal;
    const data: Prisma.ArtistWalletEarningUpdateInput = {
      balanceCreditedAt: new Date(),
      customerName: name,
      bookingAmountInr: booking.amountInr,
      platformFeeInr: booking.platformFeeInr,
      advanceInr: adv,
      balanceInr: bal,
    };

    // If advance never landed, credit full booking amount once here.
    if (!earning.advanceCreditedAt) {
      creditNow = booking.amountInr;
      data.advanceCreditedAt = new Date();
      data.creditedInr = booking.amountInr;
    } else {
      data.creditedInr = booking.amountInr;
    }

    const updated = await tx.artistWalletEarning.update({
      where: { bookingId },
      data,
      select: earningSelect,
    });

    const wallet = await ensureWallet(tx, booking.artistProfileId);
    await tx.artistWallet.update({
      where: { id: wallet.id },
      data: {
        availableInr: { increment: creditNow },
        totalEarnedInr: { increment: creditNow },
      },
    });

    return updated;
  });
}

export async function getArtistWalletSummary(artistProfileId: string) {
  const wallet =
    (await prisma.artistWallet.findUnique({
      where: { artistProfileId },
      select: walletSelect,
    })) ??
    ({
      id: null,
      artistProfileId,
      availableInr: 0,
      totalEarnedInr: 0,
      totalWithdrawnInr: 0,
      pendingWithdrawInr: 0,
      updatedAt: null,
    } as const);

  return {
    availableInr: wallet.availableInr,
    totalEarnedInr: wallet.totalEarnedInr,
    totalWithdrawnInr: wallet.totalWithdrawnInr,
    pendingWithdrawInr: wallet.pendingWithdrawInr,
  };
}

export async function listArtistEarnings(
  artistProfileId: string,
  opts: { page?: number; limit?: number } = {},
) {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const where = { artistProfileId };
  const [totalCount, rows] = await Promise.all([
    prisma.artistWalletEarning.count({ where }),
    prisma.artistWalletEarning.findMany({
      where,
      select: earningSelect,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { earnings: rows, totalCount, page, limit };
}

export async function listArtistWithdrawals(
  artistProfileId: string,
  opts: { page?: number; limit?: number } = {},
) {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const where = { artistProfileId };
  const [totalCount, rows] = await Promise.all([
    prisma.walletWithdrawRequest.count({ where }),
    prisma.walletWithdrawRequest.findMany({
      where,
      select: withdrawSelect,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { requests: rows, totalCount, page, limit };
}

export async function createWithdrawRequest(input: {
  artistProfileId: string;
  amountInr: number;
}) {
  const amount = Math.floor(input.amountInr);
  if (!Number.isFinite(amount) || amount < 1) {
    throw new ApiError(400, "Withdrawal amount must be at least ₹1");
  }

  return prisma.$transaction(async (tx) => {
    const wallet = await ensureWallet(tx, input.artistProfileId);
    if (wallet.availableInr < amount) {
      throw new ApiError(
        400,
        `Insufficient wallet balance. Available: ₹${wallet.availableInr}`,
      );
    }

    await tx.artistWallet.update({
      where: { id: wallet.id },
      data: {
        availableInr: { decrement: amount },
        pendingWithdrawInr: { increment: amount },
      },
    });

    return tx.walletWithdrawRequest.create({
      data: {
        artistProfileId: input.artistProfileId,
        amountInr: amount,
        status: "pending",
      },
      select: withdrawSelect,
    });
  });
}

export async function listAdminEarnings(opts: {
  page?: number;
  limit?: number;
} = {}) {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const [totalCount, rows] = await Promise.all([
    prisma.artistWalletEarning.count(),
    prisma.artistWalletEarning.findMany({
      select: earningSelect,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { earnings: rows, totalCount, page, limit };
}

export async function listAdminWithdrawals(opts: {
  status?: WalletWithdrawStatus;
  page?: number;
  limit?: number;
} = {}) {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 50));
  const where = opts.status ? { status: opts.status } : {};
  const [totalCount, rows] = await Promise.all([
    prisma.walletWithdrawRequest.count({ where }),
    prisma.walletWithdrawRequest.findMany({
      where,
      select: withdrawSelect,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  return { requests: rows, totalCount, page, limit };
}

export async function getAdminWalletStats() {
  const [earned, fee, pending, approved, paid] = await Promise.all([
    prisma.artistWalletEarning.aggregate({ _sum: { creditedInr: true, bookingAmountInr: true, platformFeeInr: true } }),
    prisma.booking.aggregate({
      // Only paid, non-refunded bookings count toward handling fees collected.
      where: { paymentStatus: "paid", refundStatus: { not: "refunded" } },
      _sum: { platformFeeInr: true },
    }),
    prisma.walletWithdrawRequest.aggregate({
      where: { status: "pending" },
      _sum: { amountInr: true },
      _count: true,
    }),
    prisma.walletWithdrawRequest.aggregate({
      where: { status: "approved" },
      _sum: { amountInr: true },
      _count: true,
    }),
    prisma.walletWithdrawRequest.aggregate({
      where: { status: "paid" },
      _sum: { amountInr: true },
      _count: true,
    }),
  ]);

  return {
    totalArtistEarningsInr: earned._sum.creditedInr ?? 0,
    totalBookingAmountInr: earned._sum.bookingAmountInr ?? 0,
    totalPlatformFeeInr: fee._sum.platformFeeInr ?? earned._sum.platformFeeInr ?? 0,
    pendingWithdrawals: {
      count: pending._count,
      amountInr: pending._sum.amountInr ?? 0,
    },
    approvedWithdrawals: {
      count: approved._count,
      amountInr: approved._sum.amountInr ?? 0,
    },
    paidWithdrawals: {
      count: paid._count,
      amountInr: paid._sum.amountInr ?? 0,
    },
  };
}

export async function updateWithdrawStatus(input: {
  requestId: string;
  status: "approved" | "rejected" | "paid";
  adminRemark?: string | null;
  adminUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const req = await tx.walletWithdrawRequest.findUnique({
      where: { id: input.requestId },
      select: withdrawSelect,
    });
    if (!req) throw new ApiError(404, "Withdrawal request not found");

    if (input.status === "approved") {
      if (req.status !== "pending") {
        throw new ApiError(400, `Cannot approve a request in status "${req.status}"`);
      }
      return tx.walletWithdrawRequest.update({
        where: { id: req.id },
        data: {
          status: "approved",
          reviewedByUserId: input.adminUserId,
          reviewedAt: new Date(),
          adminRemark: input.adminRemark?.trim() || null,
        },
        select: withdrawSelect,
      });
    }

    if (input.status === "rejected") {
      if (req.status !== "pending" && req.status !== "approved") {
        throw new ApiError(400, `Cannot reject a request in status "${req.status}"`);
      }
      const remark = String(input.adminRemark ?? "").trim();
      if (!remark) throw new ApiError(400, "Rejection reason is required");

      const wallet = await ensureWallet(tx, req.artistProfileId);
      await tx.artistWallet.update({
        where: { id: wallet.id },
        data: {
          availableInr: { increment: req.amountInr },
          pendingWithdrawInr: { decrement: req.amountInr },
        },
      });

      return tx.walletWithdrawRequest.update({
        where: { id: req.id },
        data: {
          status: "rejected",
          adminRemark: remark,
          reviewedByUserId: input.adminUserId,
          reviewedAt: new Date(),
        },
        select: withdrawSelect,
      });
    }

    // paid
    if (req.status !== "approved" && req.status !== "pending") {
      throw new ApiError(400, `Cannot mark paid from status "${req.status}"`);
    }

    const wallet = await ensureWallet(tx, req.artistProfileId);
    await tx.artistWallet.update({
      where: { id: wallet.id },
      data: {
        pendingWithdrawInr: { decrement: req.amountInr },
        totalWithdrawnInr: { increment: req.amountInr },
      },
    });

    return tx.walletWithdrawRequest.update({
      where: { id: req.id },
      data: {
        status: "paid",
        reviewedByUserId: input.adminUserId,
        reviewedAt: new Date(),
        paidAt: new Date(),
        adminRemark: input.adminRemark?.trim() || req.adminRemark,
      },
      select: withdrawSelect,
    });
  });
}

export function toEarningDto(row: {
  id: string;
  artistProfileId: string;
  bookingId: string;
  customerUserId: string;
  customerName: string;
  eventDate: Date;
  bookingAmountInr: number;
  platformFeeInr: number;
  advanceInr: number;
  balanceInr: number;
  creditedInr: number;
  advanceCreditedAt: Date | null;
  balanceCreditedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  artist?: { id: string; stageName: string | null } | null;
}) {
  const paymentStatus = row.balanceCreditedAt
    ? "completed"
    : row.advanceCreditedAt
      ? "advance_credited"
      : "pending";

  return {
    id: row.id,
    bookingId: row.bookingId,
    artistProfileId: row.artistProfileId,
    artistName: row.artist?.stageName ?? null,
    customerUserId: row.customerUserId,
    customerName: row.customerName,
    eventDate: row.eventDate.toISOString().slice(0, 10),
    bookingAmountInr: row.bookingAmountInr,
    platformFeeInr: row.platformFeeInr,
    advanceInr: row.advanceInr,
    balanceInr: row.balanceInr,
    platformShareInr: row.advanceInr,
    artistShareInr: row.balanceInr,
    creditedInr: row.creditedInr,
    paymentStatus,
    advanceCreditedAt: row.advanceCreditedAt?.toISOString() ?? null,
    balanceCreditedAt: row.balanceCreditedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toWithdrawDto(row: {
  id: string;
  artistProfileId: string;
  amountInr: number;
  status: WalletWithdrawStatus;
  adminRemark: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  paidAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  artist?: {
    id: string;
    stageName: string | null;
    bankAccountHolder: string | null;
    bankName: string | null;
    bankAccountNumber: string | null;
    bankIfsc: string | null;
    user?: { id: string; email: string } | null;
  } | null;
}) {
  return {
    id: row.id,
    artistProfileId: row.artistProfileId,
    artistName: row.artist?.stageName ?? null,
    artistEmail: row.artist?.user?.email ?? null,
    amountInr: row.amountInr,
    status: row.status,
    adminRemark: row.adminRemark,
    reviewedByUserId: row.reviewedByUserId,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    bank: row.artist
      ? {
          holder: row.artist.bankAccountHolder,
          bankName: row.artist.bankName,
          accountNumber: row.artist.bankAccountNumber,
          ifsc: row.artist.bankIfsc,
        }
      : null,
  };
}
