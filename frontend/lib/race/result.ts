/**
 * The full result's rows, from the API's results and the race's lap file, and the race the page draws: every lap when
 * there's a file, only the start and the finish when there isn't.
 */
import { getTeamHexColor } from "@/lib/constants/teams";
import { formatLapTime, formatPoints, formatRaceTime, isClassified } from "@/lib/format";
import type { RaceResult } from "@/lib/schemas/races";
import { raceLaps, type Car, type RaceLaps, type Replay, type ReplayDriver } from "./laps";

export interface Row {
  /** The car's key on both pictures */
  code: string;
  /** The finishing place, or why there's none ("Out", "DNS", "DSQ") */
  place: string;
  name: string;
  /** The driver's page */
  href: string;
  team: string;
  start: string;
  time: string;
  points: string;
  /** Its best lap, or how many it completed in a race with no lap file */
  last: string;
  /** Its best lap was the race's fastest */
  fastest: boolean;
}

export interface Result {
  race: RaceLaps;
  rows: Row[];
  /** Every car's team colour, by its key */
  colours: Record<string, string>;
  /** What the last column holds */
  lastColumn: "Best lap" | "Laps";
}

/** Why a car has no place, in the place column's few letters. */
const NO_PLACE: Record<string, string> = { R: "Out", W: "DNS", D: "DSQ", E: "DSQ", N: "NC", F: "DNQ" };

const lapsBehind = (n: number) => `+${n} ${n === 1 ? "lap" : "laps"}`;

/**
 * Every car's race time in milliseconds. A time shorter than the car's placed ahead is a slip in the source, and the lap
 * file's stands when it fits the order: Alonso was eighth in Portugal in 2021 with a time that made him second.
 */
function raceTimes(results: RaceResult[], files: Map<string, ReplayDriver>): (number | null)[] {
  let ahead: { laps: number | null | undefined; ms: number } | null = null;
  return results.map((r) => {
    let ms = r.time_millis ?? null;
    if (ms === null || !isClassified(r.position_text)) return ms;
    if (ahead && ahead.laps === r.laps && ms < ahead.ms) {
      const file = files.get(r.driver.code ?? "")?.raceTime;
      if (file != null && file * 1000 > ahead.ms - 0.5) ms = Math.round(file * 1000);
    }
    ahead = { laps: r.laps, ms };
    return ms;
  });
}

function timeOf(r: RaceResult, winner: RaceResult, ms: number | null): string {
  if (!isClassified(r.position_text)) return r.status ?? "Retired";
  if (r === winner) return formatRaceTime(r.time_millis);
  const down = (winner.laps ?? 0) - (r.laps ?? 0);
  if (r.laps != null && winner.laps != null && down > 0) return lapsBehind(down);
  if (ms == null || winner.time_millis == null) return r.status ?? "—";
  return `+${((ms - winner.time_millis) / 1000).toFixed(3)}`;
}

/** Whether a car never started: older results give its fault as its status ("Driveshaft"), so the place says so. */
const noStart = (r: RaceResult) => r.position_text === "W" && !r.laps;

/** The race with only its start and finish: two places a car, and the seconds between them at the flag. */
function endsOnly(results: RaceResult[], keys: string[]): RaceLaps {
  const back = Math.max(0, ...results.map((r) => r.grid ?? 0));
  const winner = results[0];
  let behind = 0;
  const cars: Car[] = results.map((r, i) => {
    const ms = r.time_millis;
    const level = r.laps != null && r.laps === winner.laps;
    return {
      code: keys[i],
      name: `${r.driver.forename} ${r.driver.surname}`,
      last: r.driver.surname,
      teamId: r.constructor.ref,
      start: r.grid ? r.grid : back + ++behind,
      fromPits: r.grid === 0,
      finish: i + 1,
      status: noStart(r) ? "Did not start" : (r.status ?? ""),
      laps: 1,
      out: false,
      disqualified: false,
      places: [],
      gaps: [null, ms != null && winner.time_millis != null && level ? (ms - winner.time_millis) / 1000 : null],
      clock: [0, ms == null ? 0 : ms / 1000],
      stops: [],
      held: [],
      passes: [],
      noTyres: true,
      redTyres: false,
    };
  });
  [...cars].sort((a, b) => a.start - b.start).forEach((c, i) => {
    c.places = [i + 1, c.finish];
    if (c.fromPits) c.start = i + 1;
  });
  return {
    laps: 1,
    cars,
    by: Object.fromEntries(cars.map((c) => [c.code, c])),
    leaders: [cars.filter((_, i) => !noStart(results[i])).reduce((a, b) => (b.places[0] < a.places[0] ? b : a), cars[0]).code, cars[0].code],
    pauses: [],
    stops: false,
    control: false,
    led: [],
    ends: true,
  };
}

/**
 * A lap file's car with the result as it stands now: its place, and the time and disqualification the stewards may have
 * changed since the file was built. Its laps are its own.
 */
function asItStands(d: ReplayDriver, r: RaceResult, pos: number, winner: RaceResult, ms: number | null): ReplayDriver {
  const gone = NO_PLACE[r.position_text ?? ""] === "DSQ";
  const status = gone ? "Disqualified" : d.status !== "Disqualified" ? d.status : r.laps === winner.laps ? "Finished" : "Lapped";
  return { ...d, pos, status, raceTime: ms == null ? d.raceTime : ms / 1000 };
}

/**
 * The page's race. `results` come in the official order. A lap file is used only when it holds the same cars; the API's
 * result wins over the file's, since the stewards can change it after the file was built.
 */
export function resultOf(results: RaceResult[], replay: Replay | null): Result | null {
  if (!results.length) return null;
  const winner = results[0];
  const codes = results.map((r) => r.driver.code ?? "");
  const known = new Set(replay?.drivers.map((d) => d.code));
  const full = replay !== null && codes.length === known.size && codes.every((c) => known.has(c));
  const keys = full ? codes : results.map((r) => r.driver.ref);
  const byCode = new Map(replay?.drivers.map((d) => [d.code, d]));
  const times = raceTimes(results, full ? byCode : new Map());
  const race = full
    ? raceLaps({ ...replay, drivers: results.map((r, i) => asItStands(byCode.get(codes[i]) as ReplayDriver, r, i + 1, winner, times[i])) })
    : endsOnly(results, keys);
  const rows = results.map((r, i): Row => {
    const driven = full ? (byCode.get(codes[i])?.laptimes ?? []) : [];
    return {
      code: keys[i],
      // The results mark some cars that broke down as withdrawn (Mexico 2019)
      place: isClassified(r.position_text) ? String(r.position) : r.position_text === "W" && r.laps ? "Out" : (NO_PLACE[r.position_text ?? ""] ?? "Out"),
      name: `${r.driver.forename} ${r.driver.surname}`,
      href: `/drivers/${r.driver.ref}`,
      team: r.constructor.name.replace(/ F1 Team$/, ""),
      // A car that withdrew before the start has a grid of 0 too
      start: r.grid == null || (r.grid === 0 && noStart(r)) ? "—" : r.grid === 0 ? "Pits" : String(r.grid),
      time: timeOf(r, winner, times[i]),
      points: formatPoints(r.points ?? 0),
      last: full ? (driven.length ? formatLapTime(Math.round(Math.min(...driven) * 1000)) : "None") : String(r.laps ?? "—"),
      fastest: full && r.fastest_lap_rank === 1,
    };
  });
  return {
    race,
    rows,
    colours: Object.fromEntries(results.map((r, i) => [keys[i], getTeamHexColor(r.constructor.ref)])),
    lastColumn: full ? "Best lap" : "Laps",
  };
}
