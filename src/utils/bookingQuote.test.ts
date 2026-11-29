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

console.log("bookingQuote.test.ts: all assertions passed");
