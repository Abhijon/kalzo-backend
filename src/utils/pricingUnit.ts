export type PricingUnit = "hour" | "event" | "plate";

/** Returns allowed pricing units for the artist's selected discipline. */
export function allowedPricingUnitsForDiscipline(
  discipline: string | null | undefined,
): PricingUnit[] {
  const normalized = String(discipline ?? "").trim().toLowerCase();
  if (
    normalized.includes("cater") ||
    normalized.includes("food") ||
    normalized.includes("chef") ||
    normalized.includes("culinary") ||
    normalized.includes("hospitality")
  ) {
    return ["plate", "event"];
  }
  return ["hour", "event"];
}

/** Validates or normalizes pricingUnit for the given discipline. */
export function resolvePricingUnitForDiscipline(
  discipline: string | null | undefined,
  requested: string | null | undefined,
): PricingUnit {
  const allowed = allowedPricingUnitsForDiscipline(discipline);
  const candidate = String(requested ?? "").trim().toLowerCase() as PricingUnit;
  if (allowed.includes(candidate)) {
    return candidate;
  }
  return allowed[0]!;
}
