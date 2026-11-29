/**
 * Server-side quote for an artist at a venue city.
 * Mirrors Kalzo-frontend src/lib/bookingPrice.ts + fees.ts (including service fee).
 */

import { serviceFee as feeForOrder } from "./walletMoney";

/** @deprecated Prefer fee on subtotal via walletMoney.serviceFee — kept for call sites. */
export function serviceFee(orderAmountInr: number): number {
  return feeForOrder(orderAmountInr);
}

export type QuoteArtist = {
  rateInr: number | null;
  pricingUnit?: string | null;
  travelSetting?: string | null;
  travelChargeInr?: number | null;
  stayChargeInr?: number | null;
  cityRates?: unknown;
  baseCity?: string | null;
};

type CityRate = {
  rate: number;
  travel: "included" | "separate" | "not_needed";
  travel_charge?: number;
  stay_charge?: number;
};

function cityRate(rates: unknown, city: string): CityRate | null {
  if (!city || !rates || typeof rates !== "object") return null;
  const key = Object.keys(rates as Record<string, unknown>).find(
    (k) => k.trim().toLowerCase() === city.trim().toLowerCase(),
  );
  const raw = key ? (rates as Record<string, Record<string, unknown>>)[key] : null;
  if (!raw || typeof raw !== "object") return null;
  const rate = Number(raw.rate);
  if (!Number.isInteger(rate) || rate <= 0) return null;
  const travelRaw = String(raw.travel ?? "");
  const travel =
    travelRaw === "included" || travelRaw === "separate" || travelRaw === "not_needed"
      ? travelRaw
      : "separate";
  const travel_charge = Number(raw.travel_charge ?? raw.travelCharge ?? 0) || 0;
  const stay_charge = Number(raw.stay_charge ?? raw.stayCharge ?? 0) || 0;
  return { rate, travel, travel_charge, stay_charge };
}

function defaultTravelStay(artist: QuoteArtist) {
  if (String(artist.travelSetting ?? "including") !== "excluding") {
    return { travel: 0, stay: 0 };
  }
  return {
    travel: Number(artist.travelChargeInr ?? 0) || 0,
    stay: Number(artist.stayChargeInr ?? 0) || 0,
  };
}

function maxQuantity(unit: string) {
  if (unit === "event") return 1;
  if (unit === "plate") return 5000;
  return 12;
}

export type ArtistQuote = {
  rate: number;
  quantity: number;
  performance: number;
  travel: number;
  stay: number;
  subtotal: number;
  fee: number;
  totalRateInr: number;
};

/** Full patron quote = performance + travel + stay + Kalzo service fee. */
export function quoteArtistForVenue(
  artist: QuoteArtist,
  opts: { city: string; quantity?: number } = { city: "" },
): ArtistQuote {
  const unit = String(artist.pricingUnit ?? "hour");
  const qty = Math.min(Math.max(1, opts.quantity ?? 1), maxQuantity(unit));
  const local = cityRate(artist.cityRates, opts.city);
  const rate = local?.rate ?? Number(artist.rateInr ?? 0);
  if (!Number.isInteger(rate) || rate <= 0) {
    throw new Error("This artist has not set a price yet.");
  }

  const fallback = defaultTravelStay(artist);
  let travel = fallback.travel;
  let stay = fallback.stay;
  if (local?.travel === "included" || local?.travel === "not_needed") {
    travel = 0;
    stay = 0;
  } else if (local?.travel === "separate") {
    const cityTravel = local.travel_charge ?? 0;
    const cityStay = local.stay_charge ?? 0;
    if (cityTravel > 0 || cityStay > 0) {
      travel = cityTravel;
      stay = cityStay;
    }
  }

  const performance = rate * qty;
  const subtotal = performance + travel + stay;
  const fee = feeForOrder(subtotal);
  return {
    rate,
    quantity: qty,
    performance,
    travel,
    stay,
    subtotal,
    fee,
    totalRateInr: subtotal + fee,
  };
}

export type PriceTag = "refund_difference" | "no_extra_payment" | "pay_difference";

export function priceDiffTag(totalRateInr: number, totalPaidInr: number): {
  priceDiffInr: number;
  priceTag: PriceTag;
} {
  const priceDiffInr = totalRateInr - totalPaidInr;
  if (priceDiffInr < 0) return { priceDiffInr, priceTag: "refund_difference" };
  if (priceDiffInr > 0) return { priceDiffInr, priceTag: "pay_difference" };
  return { priceDiffInr: 0, priceTag: "no_extra_payment" };
}
