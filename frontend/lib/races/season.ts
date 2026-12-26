/** The Races page's words: what a season's line says at rest and on each race, whatever state the race is in. */
import { raceDay } from "@/lib/format";
import { raceStart } from "@/lib/hooks/use-countdown";
import { ordinal } from "@/lib/race/story";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import type { RaceLine } from "./lines";

/** The laps of a season: its races' lines, still loading, or not to be had */
export type Lines = RaceLine[] | "loading" | "failed";

export interface SeasonRace {
  race: RaceCalendarItem;
  /** "run" once it has a result; "waiting" from its start until then; "ahead" before it */
  state: "run" | "waiting" | "ahead";
  line: RaceLine | null;
  /** Its name on the line: "Italy", or "Monza" in a year with two races in Italy */
  label: string;
  /** "Sep 6", its day at the circuit */
  day: string;
  /** "Monza, Italy" */
  place: string;
  headline: string;
  fact: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A date (YYYY-MM-DD) as "Sep 6". */
export function shortDay(date: string | null): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(date ?? "");
  const month = m ? MONTHS[Number(m[1]) - 1] : undefined;
  return m && month ? `${month} ${Number(m[2])}` : "Date to come";
}

const COUNTRY: Record<string, string> = { UK: "Britain", UAE: "Abu Dhabi" };

/** The shortest name that tells a race from the season's others: its country, else its city, else the race's own. */
export function labelOf(race: RaceCalendarItem, season: RaceCalendarItem[]): string {
  const { location, country, name } = race.circuit;
  const twice = (of: (r: RaceCalendarItem) => string | null) => season.filter((r) => of(r) === of(race)).length > 1;
  if (twice((r) => r.circuit.location)) return race.name.replace(/ Grand Prix.*$/, "");
  // A race named after its city goes by it (Miami, Las Vegas, São Paulo), but for Mexico's, whose names go back and forth
  const byCity = location && race.name.startsWith(location) && country !== "Mexico";
  if (location && (byCity || twice((r) => r.circuit.country))) return location;
  return country ? (COUNTRY[country] ?? country) : (location ?? name);
}

function placeOf({ location, country, name }: RaceCalendarItem["circuit"]): string {
  if (!location) return country ?? name;
  return country && country !== location ? `${location}, ${country}` : location;
}

export const winnerName = ({ winner }: RaceCalendarItem) => (winner ? `${winner.forename} ${winner.surname}`.trim() : "");

/** How the winner started: "pole", "19th" or "the pit lane"; null when it isn't recorded. */
export function startOf({ winner }: RaceCalendarItem): string | null {
  if (winner?.grid == null) return null;
  return winner.grid === 0 ? "the pit lane" : winner.grid === 1 ? "pole" : ordinal(winner.grid);
}

/** A season's races in the order they're run, each with its line and words. `now` is the reader's clock. */
export function seasonOf(races: RaceCalendarItem[], lines: Lines, now: number): SeasonRace[] {
  const byRound = new Map(Array.isArray(lines) ? lines.map((l) => [l.round, l]) : []);
  const inOrder = [...races].sort((a, b) => a.round - b.round);
  const next = inOrder.find((r) => stateOf(r, now) === "ahead");
  return inOrder.map((race) => {
    const state = stateOf(race, now);
    const line = state === "run" ? (byRound.get(race.round) ?? null) : null;
    const day = shortDay(raceDay(race));
    return { race, state, line, label: labelOf(race, races), day, place: placeOf(race.circuit), ...wordsOf(race, state, line, lines, day, race === next) };
  });
}

function stateOf(race: RaceCalendarItem, now: number): SeasonRace["state"] {
  if (race.winner) return "run";
  return race.date && raceStart(race.date, race.time) <= now ? "waiting" : "ahead";
}

function wordsOf(race: RaceCalendarItem, state: SeasonRace["state"], line: RaceLine | null, lines: Lines, day: string, next: boolean) {
  if (race.winner && state === "run") {
    const from = startOf(race);
    return { headline: `${race.winner.surname} won${from ? ` from ${from}` : ""}.`, fact: line?.fact ?? NO_LAPS[Array.isArray(lines) ? "none" : lines] };
  }
  if (state === "waiting") return { headline: "The result isn't in yet.", fact: `The race was on ${day}. Its part of the line is drawn once the result is in.` };
  const place = race.circuit.location ?? race.circuit.name;
  return {
    headline: race.date ? `${place}, ${day}.` : `${place} is still to come.`,
    fact: next ? "The next race. Its part of the line is drawn after the finish." : "Still to come. Its part of the line is drawn after the finish.",
  };
}

const NO_LAPS = {
  none: "Its laps aren't in yet, so the line runs straight through.",
  failed: "Its laps didn't load, so the line runs straight through.",
  loading: "",
};

/** The words at rest. The title has two parts, a line each on a phone; the lines under it say what the drawing is. */
export function atRest(season: SeasonRace[], lines: Lines): { title: [string, string]; under: string[]; loops: boolean } {
  const of = (state: SeasonRace["state"]) => season.filter((r) => r.state === state);
  const [run, waiting, ahead] = [of("run"), of("waiting"), of("ahead")];
  const over = run.length + waiting.length;
  const changes = run.reduce((n, r) => n + (r.line ? r.line.led.length - 1 : 0), 0);
  const loops = lines !== "failed" && run.some((r) => r.line);
  // A race whose laps aren't in leaves the season's changes of leader uncounted, and is named
  const without = Array.isArray(lines) ? run.filter((r) => !r.line) : [];
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  // A race that's over is never still to go, whether its result is in or not
  let title: [string, string] = [`${count(season.length, "race")}.`, loops && !without.length ? `${count(changes, "lead change")}.` : ""];
  if (!over) title = [count(season.length, "race"), "to come."];
  else if (ahead.length) title = [`${count(over, "race")} run,`, `${ahead.length} to go.`];
  else if (waiting.length) title = [`${count(over, "race")} run,`, `${count(waiting.length, "result")} to come.`];
  const under = [
    loops ? "One loop means one lead change." : "",
    lines === "failed" ? "How the lead changed didn't load." : "",
    without.length ? (without.length === 1 ? `${without[0].label}'s laps aren't in yet.` : `${without.length} races' laps aren't in yet.`) : "",
    mostWins(run),
    ahead.length && waiting.length ? (waiting.length === 1 ? `${waiting[0].label}'s result isn't in yet.` : `${waiting.length} results aren't in yet.`) : "",
    ahead.length ? `${over ? "Next" : "First"}: ${ahead[0].label}, ${ahead[0].day}.` : "",
    over ? "" : "The line is inked in as they're run.",
  ];
  return { title, under: under.filter(Boolean), loops };
}

/** "Antonelli won 10, the most." Nothing while a season is too young for it, or when three or more share it. */
function mostWins(run: SeasonRace[]): string {
  const wins = new Map<string, { last: string; n: number }>();
  for (const { race } of run) {
    const name = winnerName(race);
    wins.set(name, { last: race.winner?.surname ?? name, n: (wins.get(name)?.n ?? 0) + 1 });
  }
  const most = Math.max(0, ...[...wins.values()].map((w) => w.n));
  const top = [...wins.values()].filter((w) => w.n === most);
  if (most < 2 || top.length > 2) return "";
  return top.length === 1 ? `${top[0].last} won ${most}, the most.` : `${top[0].last} and ${top[1].last} won ${most} each.`;
}
