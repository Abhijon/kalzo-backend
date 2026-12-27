import type { PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  getRazorpayClient,
  inrToPaise,
  razorpayKeyId,
  verifyPaymentSignature,
} from "../lib/razorpay";
import { ApiError } from "../utils/apiError";
import { newBookingCodes } from "../utils/bookingCodes";
import { PAYMENT_STATUS } from "../utils/paymentStatus";
import { customerChargeInr } from "../utils/walletMoney";
import { bookingSelect } from "./booking.service";
import * as bookingNotify from "./bookingNotify.service";

function chargeInr(booking: { amountInr: number; platformFeeInr?: number | null }) {
  return customerChargeInr(booking.amountInr, booking.platformFeeInr ?? 0);
}

const payableStatuses = ["pending", "accepted"] as const;

function assertCustomerOwnsBooking(
  booking: { customerUserId: string } | null,
  userId: string,
) {
  if (!booking) throw new ApiError(404, "Booking not found");
  if (booking.customerUserId !== userId) {
    throw new ApiError(403, "You do not have access to this booking");
  }
}

function assertPayable(booking: {
  status: string;
  amountInr: number;
  paymentStatus: string;
}) {
  if (booking.paymentStatus === PAYMENT_STATUS.PAID) {
    throw new ApiError(409, "Booking is already paid");
  }
  if (!(payableStatuses as readonly string[]).includes(booking.status)) {
    throw new ApiError(400, `Cannot pay for a booking in status "${booking.status}"`);
  }
  if (!booking.amountInr || booking.amountInr < 1) {
    throw new ApiError(400, "Booking amount must be at least ₹1 to charge");
  }
}

export type CreateOrderResult = {
  bookingId: string;
  amountInr: number;
  amountPaise: number;
  currency: "INR";
  keyId: string | null;
  orderId: string;
  paymentStatus: PaymentStatus;
  reused: boolean;
  alreadyPaid?: boolean;
};

type BookingRow = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

async function markBookingPaidAtomic(input: {
  bookingId: string;
  orderId: string;
  paymentId: string;
}): Promise<{ booking: BookingRow; alreadyPaid: boolean }> {
  const codes = newBookingCodes();
  const prior = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: { amountInr: true, platformFeeInr: true, totalPaidInr: true },
  });
  const computedCharge = prior ? chargeInr(prior) : 0;
  let totalPaidInr =
    prior && prior.totalPaidInr > 0 ? prior.totalPaidInr : computedCharge;
  // Never persist artist-only totals when a platform fee exists.
  if (
    prior &&
    (prior.platformFeeInr ?? 0) > 0 &&
    totalPaidInr === prior.amountInr
  ) {
    totalPaidInr = computedCharge;
  }

  const updated = await prisma.booking.updateMany({
    where: {
      id: input.bookingId,
      paymentStatus: {
        in: [PAYMENT_STATUS.UNPAID, PAYMENT_STATUS.CREATED, PAYMENT_STATUS.FAILED],
      },
    },
    data: {
      paymentStatus: PAYMENT_STATUS.PAID,
      razorpayOrderId: input.orderId,
      razorpayPaymentId: input.paymentId,
      paidAt: new Date(),
      totalPaidInr,
      arrivalCode: codes.arrival,
      closingCode: codes.closing,
      arrivalAttempts: 0,
      closingAttempts: 0,
    },
  });

  const latest = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: bookingSelect,
  });
  if (!latest) throw new ApiError(404, "Booking not found");

  if (updated.count === 0) {
    if (latest.paymentStatus === PAYMENT_STATUS.PAID) {
      return { booking: latest, alreadyPaid: true };
    }
    throw new ApiError(409, "Could not mark booking as paid (concurrent update)");
  }

  // Late payment race: date already locked by another accepted booking.
  const locked = await applyLatePaymentDateLockInline(input.bookingId);
  return { booking: locked ?? latest, alreadyPaid: false };
}

/** Inline late-lock to avoid circular import with booking.service. */
async function applyLatePaymentDateLockInline(
  bookingId: string,
): Promise<BookingRow | null> {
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
  if (booking.status !== "pending") return null;

  const lockedCount = await prisma.booking.count({
    where: {
      artistProfileId: booking.artistProfileId,
      eventDate: booking.eventDate,
      id: { not: bookingId },
      status: {
        in: ["accepted", "arrived", "arrival_confirmed", "performing", "finished"],
      },
    },
  });
  if (lockedCount <= 0) return null;

  return prisma.booking.update({
    where: { id: bookingId },
    data: { status: "artist_unavailable" },
    select: bookingSelect,
  });
}

/** Instant Razorpay refund (partial or full). */
export async function executeInstantRazorpayRefund(input: {
  razorpayPaymentId: string;
  amountInr: number;
  notes?: Record<string, string>;
}): Promise<{ id: string }> {
  if (!input.razorpayPaymentId) {
    throw new ApiError(400, "No Razorpay payment to refund");
  }
  if (!input.amountInr || input.amountInr < 1) {
    throw new ApiError(400, "Refund amount must be at least ₹1");
  }
  const rzp = getRazorpayClient();
  try {
    const refund = (await rzp.payments.refund(input.razorpayPaymentId, {
      amount: inrToPaise(input.amountInr),
      notes: input.notes ?? {},
    })) as { id: string };
    return { id: String(refund.id) };
  } catch (err: unknown) {
    const rzpErr =
      err && typeof err === "object" && "error" in err
        ? (err as {
            error?: {
              code?: string;
              description?: string;
              reason?: string;
              field?: string;
            };
          }).error
        : undefined;
    const rawDesc = String(
      rzpErr?.description ?? (err instanceof Error ? err.message : "Razorpay refund failed"),
    ).trim();
    console.error("[razorpay] refund error", {
      paymentId: input.razorpayPaymentId,
      amountInr: input.amountInr,
      code: rzpErr?.code,
      description: rawDesc,
      reason: rzpErr?.reason,
      field: rzpErr?.field,
    });
    const isInvalidRequest = rawDesc.toLowerCase() === "invalid request sent";
    const friendlyMessage = isInvalidRequest
      ? `Razorpay could not complete this ₹${input.amountInr.toLocaleString("en-IN")} refund right now (test/merchant balance limit or settlement state). Your payment remains safe — you can switch to another artist or contact Support.`
      : rawDesc || "Razorpay refund failed";
    throw new ApiError(502, friendlyMessage);
  }
}

/**
 * Check Razorpay directly for any captured/authorized payment on an existing order.
 * Prevents double-charging if the customer's network dropped before /verify finished.
 */
export async function reconcileOrderWithRazorpay(
  booking: BookingRow,
): Promise<{ paid: boolean; booking: BookingRow }> {
  if (booking.paymentStatus === PAYMENT_STATUS.PAID) {
    return { paid: true, booking };
  }
  if (!booking.razorpayOrderId) {
    return { paid: false, booking };
  }

  try {
    const rzp = getRazorpayClient();
    const payments = (await rzp.orders.fetchPayments(booking.razorpayOrderId)) as {
      items?: Array<{ id: string; status: string; amount?: number; currency?: string }>;
    };
    const items = Array.isArray(payments?.items) ? payments.items : [];
    const captured = items.find((p) => p.status === "captured");
    if (captured) {
      const res = await markBookingPaidAtomic({
        bookingId: booking.id,
        orderId: booking.razorpayOrderId,
        paymentId: String(captured.id),
      });
      if (!res.alreadyPaid) {
        void bookingNotify.notifyArtistBookingPaid(booking.id);
      }
      return { paid: true, booking: res.booking };
    }

    const authorized = items.find((p) => p.status === "authorized");
    if (authorized) {
      const amountPaise = inrToPaise(chargeInr(booking));
      await rzp.payments.capture(String(authorized.id), amountPaise, "INR");
      const res = await markBookingPaidAtomic({
        bookingId: booking.id,
        orderId: booking.razorpayOrderId,
        paymentId: String(authorized.id),
      });
      if (!res.alreadyPaid) {
        void bookingNotify.notifyArtistBookingPaid(booking.id);
      }
      return { paid: true, booking: res.booking };
    }
  } catch {
    // Best-effort reconciliation; caller decides whether to proceed.
  }

  return { paid: false, booking };
}

/**
 * Create (or idempotently reuse) a Razorpay order for a booking.
 * - Already paid (or reconciled as paid on Razorpay) → short-circuit with alreadyPaid: true
 * - Same Idempotency-Key (and !forceNew) → return existing order
 * - New Idempotency-Key or forceNew (e.g. retry after cancel/failure) → reconcile old order first,
 *   then create a fresh Razorpay order so cancelled/failed intents are never reused.
 */
export async function createPaymentOrder(input: {
  bookingId: string;
  customerUserId: string;
  idempotencyKey: string;
  forceNew?: boolean;
}): Promise<CreateOrderResult> {
  const key = input.idempotencyKey.trim();
  if (key.length < 8 || key.length > 128) {
    throw new ApiError(400, "Idempotency-Key must be 8–128 characters");
  }

  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: bookingSelect,
  });
  assertCustomerOwnsBooking(booking, input.customerUserId);
  assertPayable(booking!);

  // Same key already used on another booking
  const byKey = await prisma.booking.findUnique({
    where: { paymentIdempotencyKey: key },
    select: { id: true, razorpayOrderId: true, paymentStatus: true, amountInr: true },
  });
  if (byKey && byKey.id !== input.bookingId) {
    throw new ApiError(409, "Idempotency-Key was already used for another booking");
  }

  const payable = chargeInr(booking!);

  // Exact idempotent retry of the same request (same key, not forcing a new order)
  if (
    !input.forceNew &&
    booking!.razorpayOrderId &&
    booking!.paymentIdempotencyKey === key &&
    booking!.paymentStatus === PAYMENT_STATUS.CREATED
  ) {
    return {
      bookingId: booking!.id,
      amountInr: payable,
      amountPaise: inrToPaise(payable),
      currency: "INR",
      keyId: razorpayKeyId(),
      orderId: booking!.razorpayOrderId,
      paymentStatus: booking!.paymentStatus as PaymentStatus,
      reused: true,
    };
  }

  if (byKey?.razorpayOrderId && byKey.paymentStatus === PAYMENT_STATUS.CREATED && !input.forceNew) {
    const byKeyCharge = chargeInr({
      amountInr: byKey.amountInr,
      platformFeeInr: 0,
    });
    // Prefer live booking fee when same booking
    const amt = byKey.id === input.bookingId ? payable : byKeyCharge;
    return {
      bookingId: byKey.id,
      amountInr: amt,
      amountPaise: inrToPaise(amt),
      currency: "INR",
      keyId: razorpayKeyId(),
      orderId: byKey.razorpayOrderId,
      paymentStatus: byKey.paymentStatus,
      reused: true,
    };
  }

  // Before issuing a fresh order, verify with Razorpay that the previous order wasn't already paid
  if (booking!.razorpayOrderId) {
    const reconciled = await reconcileOrderWithRazorpay(booking!);
    if (reconciled.paid) {
      const paidAmt = chargeInr(reconciled.booking);
      return {
        bookingId: reconciled.booking.id,
        amountInr: paidAmt,
        amountPaise: inrToPaise(paidAmt),
        currency: "INR",
        keyId: null,
        orderId: reconciled.booking.razorpayOrderId ?? booking!.razorpayOrderId,
        paymentStatus: PAYMENT_STATUS.PAID,
        reused: true,
        alreadyPaid: true,
      };
    }
  }

  const amountPaise = inrToPaise(payable);
  const rzp = getRazorpayClient();
  const order = await rzp.orders.create({
    amount: amountPaise,
    currency: "INR",
    receipt: `bk_${booking!.id.replace(/-/g, "").slice(0, 22)}_${Date.now().toString(36)}`,
    notes: {
      bookingId: booking!.id,
      customerUserId: input.customerUserId,
      artistAmountInr: String(booking!.amountInr),
      platformFeeInr: String(booking!.platformFeeInr ?? 0),
    },
  });

  const orderId = String(order.id);
  try {
    const updated = await prisma.booking.update({
      where: { id: booking!.id },
      data: {
        razorpayOrderId: orderId,
        paymentIdempotencyKey: key,
        paymentStatus: PAYMENT_STATUS.CREATED,
      },
      select: bookingSelect,
    });

    return {
      bookingId: updated.id,
      amountInr: payable,
      amountPaise,
      currency: "INR",
      keyId: razorpayKeyId(),
      orderId,
      paymentStatus: updated.paymentStatus,
      reused: false,
    };
  } catch (err: unknown) {
    // Unique collision on idempotency key under race — return winner's order
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      const again = await prisma.booking.findUnique({
        where: { id: input.bookingId },
        select: bookingSelect,
      });
      if (again?.razorpayOrderId) {
        return {
          bookingId: again.id,
          amountInr: chargeInr(again),
          amountPaise: inrToPaise(chargeInr(again)),
          currency: "INR",
          keyId: razorpayKeyId(),
          orderId: again.razorpayOrderId,
          paymentStatus: again.paymentStatus,
          reused: true,
        };
      }
    }
    throw err;
  }
}

export type VerifyPaymentResult = {
  booking: Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;
  alreadyPaid: boolean;
};

/**
 * Verify Razorpay Checkout signature and mark booking paid (idempotent).
 */
export async function verifyPayment(input: {
  bookingId: string;
  customerUserId: string;
  orderId: string;
  paymentId: string;
  signature: string;
}): Promise<VerifyPaymentResult> {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: bookingSelect,
  });
  assertCustomerOwnsBooking(booking, input.customerUserId);

  if (booking!.paymentStatus === PAYMENT_STATUS.PAID) {
    if (
      booking!.razorpayPaymentId &&
      booking!.razorpayPaymentId !== input.paymentId
    ) {
      throw new ApiError(409, "Booking already paid with a different payment");
    }
    return { booking: booking!, alreadyPaid: true };
  }

  if (!booking!.razorpayOrderId) {
    throw new ApiError(400, "No payment order exists for this booking. Create an order first.");
  }
  if (booking!.razorpayOrderId !== input.orderId) {
    throw new ApiError(400, "Order id does not match this booking");
  }

  const ok = verifyPaymentSignature({
    orderId: input.orderId,
    paymentId: input.paymentId,
    signature: input.signature,
  });
  if (!ok) throw new ApiError(400, "Invalid Razorpay payment signature");

  return markBookingPaidAtomic({
    bookingId: input.bookingId,
    orderId: input.orderId,
    paymentId: input.paymentId,
  });
}

/**
 * Mark an open payment attempt as failed/cancelled so the next Pay click
 * creates a brand-new Razorpay order. Checks Razorpay first to avoid losing
 * a payment that actually succeeded before the client disconnected.
 */
export async function markPaymentAttemptEnded(input: {
  bookingId: string;
  customerUserId: string;
  orderId?: string;
}): Promise<{ booking: BookingRow; alreadyPaid: boolean }> {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: bookingSelect,
  });
  assertCustomerOwnsBooking(booking, input.customerUserId);

  if (booking!.paymentStatus === PAYMENT_STATUS.PAID) {
    return { booking: booking!, alreadyPaid: true };
  }

  if (booking!.razorpayOrderId) {
    const reconciled = await reconcileOrderWithRazorpay(booking!);
    if (reconciled.paid) {
      return { booking: reconciled.booking, alreadyPaid: true };
    }
  }

  // Only reset if caller didn't specify a different orderId
  if (!input.orderId || booking!.razorpayOrderId === input.orderId) {
    const updated = await prisma.booking.update({
      where: { id: input.bookingId },
      data: {
        paymentStatus: PAYMENT_STATUS.FAILED,
        razorpayOrderId: null,
        paymentIdempotencyKey: null,
      },
      select: bookingSelect,
    });
    return { booking: updated, alreadyPaid: false };
  }

  return { booking: booking!, alreadyPaid: false };
}

export async function getPaymentStatus(input: {
  bookingId: string;
  customerUserId: string;
}) {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    select: bookingSelect,
  });
  assertCustomerOwnsBooking(booking, input.customerUserId);

  if (
    booking!.paymentStatus !== PAYMENT_STATUS.PAID &&
    booking!.razorpayOrderId
  ) {
    const reconciled = await reconcileOrderWithRazorpay(booking!);
    return reconciled.booking;
  }

  return booking!;
}

/**
 * Handle verified Razorpay webhook events (`payment.captured`, `order.paid`, `payment.failed`).
 */
export async function handleRazorpayWebhook(payload: {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; notes?: Record<string, string> } };
    order?: { entity?: { id?: string; notes?: Record<string, string> } };
  };
}): Promise<{ handled: boolean; bookingId?: string }> {
  const event = String(payload?.event || "");
  const paymentEntity = payload?.payload?.payment?.entity;
  const orderEntity = payload?.payload?.order?.entity;
  const orderId = paymentEntity?.order_id || orderEntity?.id;
  const paymentId = paymentEntity?.id;
  const bookingIdFromNotes =
    paymentEntity?.notes?.bookingId || orderEntity?.notes?.bookingId;

  if (!orderId && !bookingIdFromNotes) {
    return { handled: false };
  }

  const booking = await prisma.booking.findFirst({
    where: orderId
      ? { OR: [{ razorpayOrderId: orderId }, ...(bookingIdFromNotes ? [{ id: bookingIdFromNotes }] : [])] }
      : { id: bookingIdFromNotes! },
    select: bookingSelect,
  });
  if (!booking) return { handled: false };

  if (event === "payment.captured" || event === "order.paid") {
    if (booking.paymentStatus !== PAYMENT_STATUS.PAID && paymentId && orderId) {
      const res = await markBookingPaidAtomic({
        bookingId: booking.id,
        orderId,
        paymentId,
      });
      if (!res.alreadyPaid) {
        void bookingNotify.notifyArtistBookingPaid(booking.id);
      }
    }
    return { handled: true, bookingId: booking.id };
  }

  if (event === "payment.failed") {
    if (
      booking.paymentStatus === PAYMENT_STATUS.CREATED &&
      (!orderId || booking.razorpayOrderId === orderId)
    ) {
      await prisma.booking.updateMany({
        where: {
          id: booking.id,
          paymentStatus: PAYMENT_STATUS.CREATED,
          ...(orderId ? { razorpayOrderId: orderId } : {}),
        },
        data: {
          paymentStatus: PAYMENT_STATUS.FAILED,
          razorpayOrderId: null,
          paymentIdempotencyKey: null,
        },
      });
    }
    return { handled: true, bookingId: booking.id };
  }

  return { handled: false, bookingId: booking.id };
}
