/** A season's championship as the Standings page tells it: the order, the points and the words after every race. */
import { formatPoints, isClassified, raceDay } from "@/lib/format";
import { raceStart } from "@/lib/hooks/use-countdown";
import { ordinal } from "@/lib/race/story";
import { labelOf, shortDay } from "@/lib/races/season";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import type { SeasonTable } from "@/lib/schemas/season-table";

export interface Race {
  round: number;
  /** "Monaco Grand Prix" */
  name: string;
  /** "Monte Carlo": two races in one country are told apart by it */
  city: string;
  /** The city as a sentence has it: "Sakhir’s 2nd race" in a year that went there twice */
  where: string;
  /** "Monaco", the shortest name that tells it from the season's others */
  label: string;
  circuit: string;
  /** Whether its weekend had a sprint too */
  sprint: boolean;
  /** "May 24", its day at the circuit */
  day: string;
  /** Whether the standings have it, its winner is known and they don't, it has been run and nothing's known, or it's still to come */
  state: "in" | "won" | "due" | "ahead";
  /** Who won it, once that's known */
  winner: string | null;
}

export interface Driver {
  ref: string;
  /** "ANT", or the start of the name of a driver without one */
  code: string;
  first: string;
  last: string;
  place: number;
  points: number;
  wins: number;
  /** The team he drove for last */
  team: string;
  /** What each weekend gave him: null for one he had no part in, 0 for one that gave him nothing */
  weekends: Weekend[];
}

/** One driver's or team's weekend */
export interface Weekend {
  points: number | null;
  won: boolean;
}

export interface Team {
  ref: string;
  name: string;
  place: number;
  points: number;
  wins: number;
  weekends: Weekend[];
}

/** One driver after one race */
export interface Standing {
  driver: Driver;
  /** His place in the official table, or null before he's in it */
  place: number | null;
  points: number;
  gain: number;
  wins: number;
  /** The team he had last driven for by then */
  team: string;
  /** How the Grand Prix ended for him: a place, a letter, or null when he wasn't in it */
  ended: string | null;
}

/** The championship after one race: everyone in order, and the page's words for it */
export interface Table {
  order: Standing[];
  /** Who the headline is about, in two parts: a phone has a line for each */
  headline: [string, string];
  line: string;
}

export interface Season {
  year: number;
  /** Every race of the season, the ones to come too */
  races: Race[];
  drivers: Driver[];
  teams: Team[];
  /** After each race that has standings, so as many as have been run */
  tables: Table[];
  over: boolean;
}

export const count = (n: number, what: string) => `${formatPoints(n)} ${what}${n === 1 ? "" : "s"}`;
export const times = (n: number) => (n === 2 ? "twice" : `${n} times`);
/** A team's name without the part they all share */
export const shortTeam = (name: string) => name.replace(/ F1 Team$/, "");
export const fullName = ({ first, last }: Driver) => `${first} ${last}`.trim();

/** A team's name by its ref. One that isn't in the table goes by its ref, written out. */
export const teamName = ({ teams }: Season, ref: string) =>
  teams.find((t) => t.ref === ref)?.name ?? ref.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/** What a weekend gave, from the points before and after it. */
const gainOf = (after: (number | null)[], k: number) => (after[k] ?? 0) - (k ? (after[k - 1] ?? 0) : 0);

/**
 * Whether he had a part in the weekend, by how its Grand Prix ended for him. One who was entered and didn't start had none,
 * unless it had a sprint: everyone since 2018 who sat out a sprint weekend's Grand Prix had raced its sprint
 * (season.test.ts has them all).
 */
export const tookPart = (ended: string | null, sprint: boolean) => ended !== null && (ended !== "W" || sprint);

export const hasStarted = ({ date, time }: RaceCalendarItem, now: number) => date !== null && raceStart(date, time) <= now;

/** What's still to come after the last standings: a race that's been run waits for its result, then for its points to be counted. */
export function leftOf(races: Pick<Race, "state">[]): string {
  const [won, waiting, ahead] = (["won", "due", "ahead"] as const).map((state) => races.filter((r) => r.state === state).length);
  const left = [won && `${count(won, "race")} to count`, waiting && `${count(waiting, "result")} to come`, ahead && `${count(ahead, "race")} to go`];
  return `${left.filter(Boolean).join(", ")}.`;
}

/**
 * The season on the reader's clock, or null when it can't be told: there are no standings, or the calendar is missing
 * one of their races.
 */
export function seasonOf(table: SeasonTable, calendar: RaceCalendarItem[], now: number): Season | null {
  const at = new Map(table.rounds.map((round, k) => [round, k]));
  const last = table.rounds.at(-1);
  if (last === undefined || !table.drivers.length || !table.rounds.every((round) => calendar.some((r) => r.round === round))) return null;
  // A race in the middle of the season with no result was never run
  const listed = [...calendar].sort((a, b) => a.round - b.round).filter((r) => at.has(r.round) || r.round > last);
  const winners = table.rounds.map((_, k) => table.drivers.find((d) => d.results[k] === "1") ?? null);
  const cities = listed.map((race) => race.circuit.location ?? race.circuit.country ?? race.name.replace(/ Grand Prix$/, ""));
  const races = listed.map((race, i): Race => {
    const k = at.get(race.round);
    const city = cities[i];
    const visits = cities.flatMap((c, j) => (c === city ? [j] : []));
    return {
      round: race.round,
      name: race.name,
      city,
      where: visits.length > 1 ? `${city}’s ${ordinal(visits.indexOf(i) + 1)} race` : city,
      label: labelOf(race, calendar),
      circuit: race.circuit.name,
      sprint: table.sprints.includes(race.round),
      day: shortDay(raceDay(race)),
      state: k !== undefined ? "in" : race.winner ? "won" : hasStarted(race, now) ? "due" : "ahead",
      winner: (k === undefined ? race.winner : winners[k])?.surname ?? null,
    };
  });

  const teamAt = (d: SeasonTable["drivers"][number], k: number) =>
    (d.teams.findLast((t) => t.from_round <= table.rounds[k]) ?? d.teams[0])?.ref ?? "";
  const ran = table.rounds.map((_, k) => table.drivers.some((d) => d.results[k] !== null));
  const drivers = table.drivers.map(
    (d): Driver => ({
      ref: d.ref,
      code: d.code ?? d.surname.slice(0, 3).toUpperCase(),
      first: d.forename,
      last: d.surname,
      place: d.position,
      points: d.points,
      wins: d.wins,
      team: d.teams.at(-1)?.ref ?? "",
      weekends: table.rounds.map((_, k) => {
        const gain = gainOf(d.after, k);
        // Who raced the sprint of a Grand Prix that was never run isn't known, so everyone in the table by then did
        const part = ran[k] ? tookPart(d.results[k], races[k].sprint) : d.after[k] !== null;
        return { points: part || gain ? gain : null, won: d.results[k] === "1" };
      }),
    }),
  );
  const teams = table.teams.map(
    (t): Team => ({
      ref: t.ref,
      name: t.name,
      place: t.position,
      points: t.points,
      wins: t.wins,
      weekends: table.rounds.map((_, k) => {
        const winner = winners[k];
        const gain = gainOf(t.after, k);
        // One with fewer points than before was sold and starts from none (Force India, 2018), or lost more to the stewards than
        // it took: the weekend gave it what its drivers took. A smaller loss comes off its weekend (Racing Point, 2020)
        const took = gain < 0 ? table.drivers.reduce((sum, d) => sum + (teamAt(d, k) === t.ref ? gainOf(d.after, k) : 0), 0) : gain;
        return { points: t.after[k] === null ? null : took, won: winner !== null && teamAt(winner, k) === t.ref };
      }),
    }),
  );

  const wins = new Map<string, number>();
  const orders = table.rounds.map((_, k) => {
    const winner = winners[k];
    if (winner) wins.set(winner.ref, (wins.get(winner.ref) ?? 0) + 1);
    const order = table.drivers.map(
      (d, i): Standing => ({
        driver: drivers[i],
        place: d.places[k],
        points: d.after[k] ?? 0,
        gain: gainOf(d.after, k),
        wins: wins.get(d.ref) ?? 0,
        team: teamAt(d, k),
        ended: d.results[k],
      }),
    );
    // Those not in the table yet come after it, in the order they ended the season
    return order.sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || a.driver.place - b.driver.place);
  });
  const over = races.length === table.rounds.length;
  const run = races.slice(0, table.rounds.length);
  const tables = orders.map((order, k): Table => {
    const final = k === orders.length - 1;
    const [lead, second] = order;
    const gap = lead.points - (second?.points ?? 0);
    const current = final && !over;
    const headline: [string, string] = gap
      ? [`${lead.driver.last} ${final && over ? "won" : current ? "leads" : "led"}`, `by ${count(gap, "point")}.`]
      : ["The leaders", `${current ? "are" : "were"} level on points.`];
    let line = final && over ? seasonLine(orders, run) : raceLine(orders, run, k);
    if (current) line = `${line} ${leftOf(races.slice(orders.length))}`;
    return { order, headline, line };
  });
  return { year: table.season, races, drivers, teams, tables, over };
}

const lead = (order: Standing[]) => order[0].points - (order[1]?.points ?? 0);

/** How the champion's lead came about, once the season is over. */
function seasonLine(orders: Standing[][], races: Race[]): string {
  const n = orders.length;
  const champion = orders[n - 1][0].driver;
  let start = n - 1;
  while (start > 0 && orders[start - 1][0].driver === champion && lead(orders[start - 1])) start--;
  if (!start) return `${champion.last} led after all ${n} race weekends and won ${count(champion.wins, "race")}.`;
  const before = orders[start - 1];
  const { where } = races[start];
  const his = before.find((s) => s.driver === champion)?.points ?? 0;
  const behind = before[0].points - his;
  if (start === n - 1) {
    if (behind) return `${champion.last} went into ${where} ${count(behind, "point")} behind ${before[0].driver.last}.`;
    const rival = before.find((s) => s.driver !== champion && s.points === his);
    return `${champion.last} and ${rival?.driver.last} went into ${where} level on points.`;
  }
  if (behind) return `${champion.last} took the lead from ${before[0].driver.last} in ${where} and kept it.`;
  return `${champion.last} led outright after ${where} and stayed ahead for the remaining ${count(n - start - 1, "race")}.`;
}

/** What one race did to the championship. */
function raceLine(orders: Standing[][], races: Race[], k: number): string {
  const [first] = orders[k];
  const { where } = races[k];
  const before = k ? orders[k - 1][0] : null;
  if (before && before.driver !== first.driver && lead(orders[k])) {
    return `${first.driver.last} passed ${before.driver.last} in the standings after ${where}.`;
  }
  const winner = orders[k].find((s) => s.ended === "1");
  if (winner) return `${winner.driver.last} won in ${where} and took ${count(winner.gain, "point")} from the weekend.`;
  return `After ${where}, ${first.driver.last} had ${count(first.points, "point")}.`;
}

/** U is a result with no place in it: he raced, and that's all that's known */
const ENDED: Record<string, string> = { R: "Retired", D: "Disqualified", N: "Not classified", U: "Raced" };

/** One true thing about a driver: his season's best once it's over, else what the race under the hand gave him. */
export function factOf({ tables, races, over }: Season, ref: string, k: number): string {
  const rows = tables.map(({ order }) => order.find((s) => s.driver.ref === ref));
  const row = rows[k];
  if (!row) return "";
  const { where, sprint } = races[k];
  if (!over || k < tables.length - 1) {
    const { ended, gain } = row;
    const took = `Took ${count(gain, "point")} from the weekend`;
    if (row.place === null && !tookPart(ended, sprint)) {
      const first = rows.findIndex((s, j) => s && tookPart(s.ended, races[j].sprint));
      return first < 0 ? "Not in the table yet." : `First raced this season in ${races[first].where}.`;
    }
    if (ended === null || ended === "W") {
      const out = `${ended ? "Didn’t start" : "Didn’t race"}${sprint ? " the Grand Prix" : ""}`;
      return gain ? `${out} in ${where}. ${took}.` : `${out} in ${where}.`;
    }
    if (isClassified(ended)) return `${ordinal(Number(ended))} in ${where}, with ${count(gain, "point")} from the weekend.`;
    return `${ENDED[ended] ?? "Didn’t finish"} in ${where}${gain ? `, with ${count(gain, "point")} from the weekend` : ""}.`;
  }

  const n = rows.length;
  let run = 0;
  let streak = { of: 0, end: 0 };
  let best = { place: Infinity, at: 0, of: 0 };
  let richest = { gain: 0, at: 0, of: 0 };
  let lowest = { place: 0, at: 0 };
  rows.forEach((s, j) => {
    if (!s) return;
    run = s.ended === "1" ? run + 1 : 0;
    if (run > streak.of) streak = { of: run, end: j };
    const place = isClassified(s.ended) ? Number(s.ended) : Infinity;
    if (place < best.place) best = { place, at: j, of: 0 };
    if (place === best.place) best.of++;
    if (s.gain > richest.gain) richest = { gain: s.gain, at: j, of: 0 };
    if (s.gain === richest.gain) richest.of++;
    // A place in the first few races says little about a season
    if (j >= Math.floor(n / 4) && j < n - 1 && s.place !== null && s.place > lowest.place) lowest = { place: s.place, at: j };
  });
  if (streak.of >= 3) return `Won ${streak.of} in a row, from ${races[streak.end - streak.of + 1].where} to ${races[streak.end].where}.`;
  if (row.place !== null && lowest.place - row.place >= 3) {
    return `Climbed from ${ordinal(lowest.place)} after ${races[lowest.at].where} to ${ordinal(row.place)}.`;
  }
  if (row.wins && richest.gain) {
    const points = count(richest.gain, "point");
    return `Best weekend was ${richest.of > 1 ? `${points}, ${times(richest.of)}` : `${races[richest.at].where}, with ${points}`}.`;
  }
  // A result with no place in it may have been his best
  const known = !rows.some((s) => s?.ended === "U");
  if (known && best.place < Infinity) return `Best finish was ${ordinal(best.place)}${best.of > 1 ? `, ${times(best.of)}` : ` in ${races[best.at].where}`}.`;
  if (row.points) return `Finished the season with ${count(row.points, "point")}.`;
  return known ? "Never finished a race." : "Finished the season without a point.";
}
