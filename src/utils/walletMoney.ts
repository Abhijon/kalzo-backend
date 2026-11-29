/** Artist advance share credited on booking accept. */
export const ADVANCE_SHARE = 0.25;

/**
 * Kalzo service fee charged to the customer.
 * Based on artist order subtotal (performance + travel + stay), not hourly rate alone.
 */
export function serviceFee(orderAmountInr: number): number {
  if (!Number.isFinite(orderAmountInr) || orderAmountInr < 1) return 0;
  if (orderAmountInr <= 2499) return 99;
  if (orderAmountInr <= 4999) return 199;
  if (orderAmountInr <= 7499) return 299;
  return 500;
}

export function advanceInr(bookingAmountInr: number): number {
  return Math.round(bookingAmountInr * ADVANCE_SHARE);
}

export function balanceInr(bookingAmountInr: number): number {
  return bookingAmountInr - advanceInr(bookingAmountInr);
}

/** What Razorpay should charge the customer. */
export function customerChargeInr(artistAmountInr: number, platformFeeInr: number): number {
  return Math.max(0, Math.floor(artistAmountInr) + Math.floor(platformFeeInr));
}
