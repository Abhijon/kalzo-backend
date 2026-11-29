/**
 * Lightweight verification for open-booking quote + status helpers.
 * Run: bunx tsx src/utils/bookingQuote.test.ts
 */
import assert from "node:assert/strict";
import {
  BOOKING_STATUS,
  DATE_LOCK_STATUSES,
  canTransition,
} from "./bookingStatus";
import { priceDiffTag, quoteArtistForVenue, serviceFee } from "./bookingQuote";

assert.equal(serviceFee(2000), 99);
assert.equal(serviceFee(4000), 199);
assert.equal(serviceFee(6000), 299);
assert.equal(serviceFee(9000), 500);

const quote = quoteArtistForVenue(
  {
    rateInr: 3000,
    pricingUnit: "hour",
    travelSetting: "excluding",
    travelChargeInr: 500,
    stayChargeInr: 200,
    cityRates: {},
  },
  { city: "Jaipur", quantity: 1 },
);
assert.equal(quote.performance, 3000);
assert.equal(quote.travel, 500);
assert.equal(quote.stay, 200);
assert.equal(quote.fee, 199);
assert.equal(quote.totalRateInr, 3000 + 500 + 200 + 199);

assert.deepEqual(priceDiffTag(8000, 10000), {
  priceDiffInr: -2000,
  priceTag: "refund_difference",
});
assert.deepEqual(priceDiffTag(10000, 10000), {
  priceDiffInr: 0,
  priceTag: "no_extra_payment",
});
assert.deepEqual(priceDiffTag(12000, 10000), {
  priceDiffInr: 2000,
  priceTag: "pay_difference",
});

assert.equal(canTransition(BOOKING_STATUS.PENDING, BOOKING_STATUS.ACCEPTED), true);
assert.equal(canTransition(BOOKING_STATUS.PENDING, BOOKING_STATUS.REJECTED), true);
assert.equal(canTransition(BOOKING_STATUS.ARTIST_UNAVAILABLE, BOOKING_STATUS.PENDING), false);
assert.ok(DATE_LOCK_STATUSES.includes(BOOKING_STATUS.ACCEPTED));
assert.ok(!DATE_LOCK_STATUSES.includes(BOOKING_STATUS.PENDING));

// Self-serve cyclic eligibility logic test:
// Partial refund with active balance must remain eligible for further reassignments/refunds
function isSelfServeEligible(b: {
  status: string;
  paymentStatus: string;
  refundStatus?: string;
  totalPaidInr?: number;
  amountInr?: number;
}) {
  const okStatus =
    b.status === BOOKING_STATUS.ARTIST_UNAVAILABLE || b.status === BOOKING_STATUS.REJECTED;
  if (!okStatus) return false;
  if (b.paymentStatus !== "paid") return false;
  if (b.refundStatus === "refunded" || b.status === BOOKING_STATUS.CANCELLED) return false;
  const rem = b.totalPaidInr && b.totalPaidInr > 0 ? b.totalPaidInr : (b.amountInr ?? 0);
  return rem > 0;
}

assert.equal(
  isSelfServeEligible({
    status: BOOKING_STATUS.REJECTED,
    paymentStatus: "paid",
    refundStatus: "partial_refunded",
    totalPaidInr: 7209,
  }),
  true,
);

assert.equal(
  isSelfServeEligible({
    status: BOOKING_STATUS.ARTIST_UNAVAILABLE,
    paymentStatus: "paid",
    refundStatus: "partial_refunded",
    totalPaidInr: 5000,
  }),
  true,
);

assert.equal(
  isSelfServeEligible({
    status: BOOKING_STATUS.CANCELLED,
    paymentStatus: "paid",
    refundStatus: "refunded",
    totalPaidInr: 0,
  }),
  false,
);

console.log("bookingQuote.test.ts: all assertions passed");
