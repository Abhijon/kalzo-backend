import { prisma } from "../lib/prisma";
import { formatDateOnly, WEEKDAY_ORDER, weekdayName } from "../utils/weekdays";

export {
  formatDateOnly,
  parseDateOnly,
  parseWeekday,
  weekdayFromDate,
  weekdayName,
  WEEKDAY_NAMES,
  WEEKDAY_ORDER,
} from "../utils/weekdays";

export const ACCEPTED_BOOKING_STATUSES = [
  "accepted",
  "arrived",
  "arrival_confirmed",
  "performing",
  "finished",
  "completed",
] as const;

/** Return YYYY-MM-DD strings for dates with accepted/active bookings for an artist (today onwards). */
export async function listBookedDatesForArtist(artistProfileId: string): Promise<string[]> {
  const map = await listBookedDatesForArtists([artistProfileId]);
  return map.get(artistProfileId) ?? [];
}

/** Batch-fetch booked YYYY-MM-DD dates for multiple artists in one DB query. */
export async function listBookedDatesForArtists(
  artistProfileIds: string[],
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (!artistProfileIds.length) return result;

  const nowIst = new Date(Date.now() + 330 * 60000);
  const todayUtc = new Date(
    Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate()),
  );

  const rows = await prisma.booking.findMany({
    where: {
      artistProfileId: { in: artistProfileIds },
      eventDate: { gte: todayUtc },
      status: { in: [...ACCEPTED_BOOKING_STATUSES] },
    },
    select: { artistProfileId: true, eventDate: true },
    orderBy: { eventDate: "asc" },
  });

  for (const r of rows) {
    const iso = formatDateOnly(r.eventDate);
    const list = result.get(r.artistProfileId);
    if (list) {
      if (!list.includes(iso)) list.push(iso);
    } else {
      result.set(r.artistProfileId, [iso]);
    }
  }
  return result;
}

/** Ensure all 7 weekdays exist for an artist (default inactive). */
export async function ensureWeekdays(artistProfileId: string) {
  const existing = await prisma.artistAvailabilityWeekday.findMany({
    where: { artistProfileId },
    select: { weekday: true },
  });
  const have = new Set(existing.map((r) => r.weekday));
  const missing = [0, 1, 2, 3, 4, 5, 6].filter((d) => !have.has(d));
  if (missing.length) {
    await prisma.artistAvailabilityWeekday.createMany({
      data: missing.map((weekday) => ({
        artistProfileId,
        weekday,
        isActive: false,
      })),
      skipDuplicates: true,
    });
  }
}

export async function listWeekdaysForArtist(artistProfileId: string) {
  await ensureWeekdays(artistProfileId);
  const rows = await prisma.artistAvailabilityWeekday.findMany({
    where: { artistProfileId },
  });
  const byWeekday = new Map(rows.map((r) => [r.weekday, r]));
  return WEEKDAY_ORDER.map((weekday) => {
    const row = byWeekday.get(weekday)!;
    return {
      id: row.id,
      weekday: row.weekday,
      day: weekdayName(row.weekday),
      isActive: row.isActive,
    };
  });
}

export async function setWeekdayActive(
  artistProfileId: string,
  weekday: number,
  isActive: boolean,
) {
  await ensureWeekdays(artistProfileId);
  const row = await prisma.artistAvailabilityWeekday.upsert({
    where: { artistProfileId_weekday: { artistProfileId, weekday } },
    create: { artistProfileId, weekday, isActive },
    update: { isActive },
  });
  return {
    id: row.id,
    weekday: row.weekday,
    day: weekdayName(row.weekday),
    isActive: row.isActive,
  };
}

export async function isWeekdayActive(artistProfileId: string, weekday: number) {
  const row = await prisma.artistAvailabilityWeekday.findUnique({
    where: { artistProfileId_weekday: { artistProfileId, weekday } },
  });
  return row?.isActive === true;
}

/** Public: Mon–Sun with isActive (customers use this for THIS WEEK tiles). */
export async function listPublicWeekdays(artistProfileId: string) {
  return listWeekdaysForArtist(artistProfileId);
}
