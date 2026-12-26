import { useMemo, useState } from "react";
import { ApiError } from "@/lib/api-client";
import { hasStarted, seasonOf, type Season } from "@/lib/standings/season";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { raceDay } from "@/lib/format";
import { shortDay } from "@/lib/races/season";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import { FIRST_SEASON } from "@/lib/standings/address";
import { useRaceCalendar } from "./use-races";
import { useSeasonTable } from "./use-season-table";

/** A season's championship, or why there isn't one to show. */
export type Championship =
  | { state: "here"; season: Season }
  | { state: "loading" }
  | { state: "failed"; busy: boolean; retry: () => void }
  | ({ state: "none" } & Absent);

/** What to say of a season with no standings, and the one to go to instead */
export interface Absent {
  headline: [string, string];
  line: string | null;
  instead: number;
}

export function useChampionship(year: number): Championship {
  const table = useSeasonTable(year);
  const calendar = useRaceCalendar(year);
  // Which races are over is read on the reader's clock, as it was when they came
  const asOf = calendar.dataUpdatedAt;
  const season = useMemo(() => (table.data && calendar.data ? seasonOf(table.data, calendar.data, asOf) : null), [table.data, calendar.data, asOf]);
  // The calendar says a season isn't there by a 404, and that holds while it's asked again
  const missing = calendar.error instanceof ApiError && calendar.error.status === 404;
  const [nobody, setNobody] = useState<number | null>(null);
  if (missing && nobody !== year) setNobody(year);
  const nobodys = missing || (nobody === year && !calendar.data && !calendar.error);
  if (season) return { state: "here", season };

  // One asked again after it failed has failed until it answers, so its Try again stays where it is
  const down = (q: typeof table | typeof calendar) => q.error !== null || (q.data === undefined && q.errorUpdateCount > 0);
  // Standings whose races aren't in the calendar are standings that didn't load, never a season without any
  if (down(table) || (down(calendar) && !nobodys) || (table.data?.rounds.length && (calendar.data || nobodys))) {
    const retry = () => {
      // One that failed may still have an old answer
      if (table.error || !table.data) void table.refetch();
      if (calendar.error || !calendar.data || table.data?.rounds.length) void calendar.refetch();
    };
    return { state: "failed", busy: table.isFetching || calendar.isFetching, retry };
  }
  if (table.data && (calendar.data || nobodys)) return { state: "none", ...absent(year, calendar.data ?? [], asOf) };
  return { state: "loading" };
}

/** A season with no standings: it hasn't begun, they aren't in yet, or there's no such season here. */
export function absent(year: number, races: RaceCalendarItem[], now: number): Absent {
  const first = races.reduce<RaceCalendarItem | null>((a, b) => (a && a.round < b.round ? a : b), null);
  if (!first) return { headline: ["No standings", `for ${year}.`], line: null, instead: CURRENT_SEASON };
  const instead = year > FIRST_SEASON ? year - 1 : CURRENT_SEASON;
  if (races.every((race) => hasStarted(race, now))) return { headline: ["No standings", `for ${year}.`], line: "Its races have been run, but its standings aren’t here.", instead };
  if (hasStarted(first, now)) return { headline: ["No standings yet", `for ${year}.`], line: "The season has begun, but its standings aren’t in yet.", instead };
  const { location, country, name } = first.circuit;
  return { headline: ["No points yet", `in ${year}.`], line: `The first race is in ${location ?? country ?? name}, ${shortDay(raceDay(first))}.`, instead };
}
