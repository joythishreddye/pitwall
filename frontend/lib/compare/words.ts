/** What the scales say in words: two drivers against each other after any race, and one true thing about anybody. */
import { formatPoints, isClassified } from "@/lib/format";
import { ordinal } from "@/lib/race/story";
import { count, fullName, leftOf, shortTeam, teamName, times, tookPart, type Driver, type Race, type Season } from "@/lib/standings/season";

/** One driver's season as the scales weigh it, race by race */
export interface Racer {
  driver: Driver;
  /** His points after each race that's been run */
  after: number[];
  /** What each weekend gave him */
  gains: number[];
  /** How each race ended for him: a place, a letter, or null when he wasn't in it */
  ended: (string | null)[];
  /** The team he had last driven for by each race */
  teams: string[];
  /** Whether he had a part in the weekend: its race, or the sprint before a race he didn't start */
  there: boolean[];
}

/** Everybody, in championship order. */
export function racersOf({ drivers, races, tables }: Season): Racer[] {
  // A Grand Prix nobody has a result for was never run: whoever was in the table by then was there for its sprint
  const ran = tables.map(({ order }) => order.some((s) => s.ended !== null));
  return drivers.map((driver) => {
    const rows = tables.map(({ order }) => order.find((s) => s.driver.ref === driver.ref));
    return {
      driver,
      after: rows.map((s) => s?.points ?? 0),
      gains: rows.map((s) => s?.gain ?? 0),
      ended: rows.map((s) => (s && s.ended !== "W" ? s.ended : null)),
      teams: rows.map((s) => s?.team ?? ""),
      there: rows.map((s, k) => s !== undefined && (ran[k] ? tookPart(s.ended, races[k].sprint) : s.place !== null)),
    };
  });
}

/** Four lines: where or what, the big one, and two under it. */
export interface Words {
  over: string;
  big: string;
  under: string;
  last: string;
}

/** The race after which `a` stayed ahead of `b` for good, counted from 1; 0 if he isn't ahead now. */
export function aheadFrom(a: Racer, b: Racer): number {
  let from = 0;
  for (let i = a.after.length - 1; i >= 0 && a.after[i] > b.after[i]; i--) from = i + 1;
  return from;
}

const last = (r: Racer) => r.driver.last;

/** Who's ahead of the two after `k` races, and by how much. */
function standing(a: Racer, b: Racer, k: number) {
  const [x, y] = [a.after[k - 1] ?? 0, b.after[k - 1] ?? 0];
  const [up, down] = x >= y ? [a, b] : [b, a];
  return { up, down, by: Math.abs(x - y), points: Math.max(x, y) };
}

/** How the two stand after the last race that's been run: the headline, and one line about when it was settled. */
export function verdictOf({ races, tables, over }: Season, a: Racer, b: Racer): { headline: string; line: string } {
  const run = tables.length;
  const { up, down, by, points } = standing(a, b, run);
  const left = over ? "" : ` ${leftOf(races.slice(run))}`;
  if (!by) {
    const [first, second] = [a.driver, b.driver].sort((x, y) => x.place - y.place);
    // What puts one above the other on the same points
    const each = points
      ? `with ${count(points, "point")} each. Better finishes put ${first.last} ahead, ${ordinal(first.place)} to ${ordinal(second.place)}.`
      : "without a point.";
    return { headline: `${last(a)} and ${last(b)} ${over ? "finished" : "are"} level.`, line: `They ${over ? "finished" : "are"} level, ${each}${left}` };
  }
  const from = aheadFrom(up, down);
  const behind = up.after.filter((v, i) => v < down.after[i]).length;
  const since = `the ${races[from - 1].name}, race ${from}.`;
  const line =
    from === 1
      ? `${last(up)} ${over || run === 1 ? "was" : "has been"} ahead of ${last(down)} after ${run === 1 ? "the first" : "every"} race.`
      : behind
        ? `${last(up)} ${over ? "was ahead for good after" : "has been ahead since"} ${since}`
        : // They had only been level till then, though the table may have had him under the other one
          `${last(up)} ${over ? "was" : "has"} never ${over ? "" : "been "}behind ${last(down)} on points, and ${over ? "ahead for good after" : "has been ahead since"} ${since}`;
  return {
    headline: `${last(up)} ${over ? "beat" : "leads"} ${last(down)} by ${formatPoints(by)}.`,
    line: `${line}${behind ? ` ${last(down)} had been ahead after ${count(behind, "race")}.` : ""}${left}`,
  };
}

/** The two after `k` races, as the hand runs down the dial. */
export function pairWords({ races, tables }: Season, a: Racer, b: Racer, k: number): Words {
  if (k < 1) return { over: "Before the first race", big: "Level", under: "Nobody has a point yet.", last: "" };
  const { up, down, by, points } = standing(a, b, k);
  const race = races[k - 1];
  const now = k === tables.length;
  return {
    over: `Round ${race.round} of ${races.at(-1)?.round ?? k} · ${race.label} · ${race.day}`,
    big: by ? `${last(up)} by ${formatPoints(by)}` : "Level",
    under: by
      ? `${last(up)} ${formatPoints(up.after[k - 1])}, ${last(down)} ${formatPoints(down.after[k - 1])}${now ? "" : " so far"}.`
      : `${count(points, "point")} each${now ? "" : " so far"}.`,
    last: `Points from the weekend: ${last(a)} ${formatPoints(a.gains[k - 1])}, ${last(b)} ${formatPoints(b.gains[k - 1])}.`,
  };
}

/** One driver's season: his place, team, points and one true thing. */
export function driverWords(season: Season, racers: Racer[], racer: Racer): Words {
  const { driver } = racer;
  const first = racers[0];
  const wins = driver.wins ? count(driver.wins, "win") : "no wins";
  const behind = first.driver.points - driver.points;
  const gap = behind ? `${formatPoints(behind)} behind` : "level with";
  return {
    over: `${ordinal(driver.place)} · ${shortTeam(teamName(season, driver.team))}`,
    big: fullName(driver),
    under: `${count(driver.points, "point")}, ${wins}${racer === first ? "" : `, ${gap} ${last(first)}`}.`,
    last: truthOf(season, racers, racer),
  };
}

const at = (race: Race) => `at the ${race.name}`;

/** One true thing about a driver's year. */
export function truthOf({ races, over }: Season, racers: Racer[], racer: Racer): string {
  const { driver, after, ended } = racer;
  const others = racers.filter((r) => r !== racer);
  const run = after.length;
  const end = over ? "at the end" : "now";
  const place = ordinal(driver.place);
  // How often he was in front with nobody level
  const clear = after.filter((v, i) => others.every((o) => v > o.after[i])).length;
  const share = run === 1 ? "the first race" : `${clear === run ? "every one" : clear} of the ${run} races`;
  if (clear && driver.place === 1) return `Clear in front after ${share}.`;
  if (clear) return `Clear in front after ${share}, and ${place} ${end}.`;

  const raced = ended.filter((e) => e !== null).length;
  const held = after.filter((_, k) => racers.some((r) => r.ended[k] !== null)).length;
  const places = ended.map((e) => (isClassified(e) ? Number(e) : Infinity));
  const best = Math.min(...places);
  const bests = places.filter((p) => p === best).length;
  // A result with no place in it may have been his best
  const finish = ended.includes("U")
    ? ""
    : best === Infinity
      ? "Never finished a race."
      : `Best finish: ${ordinal(best)}, ${bests === 1 ? at(races[places.indexOf(best)]) : times(bests)}.`;
  if (!raced) return over ? "Never started a race." : "Hasn’t started a race yet.";
  if (raced < held * 0.6) return `Raced in ${raced} of the ${held}. ${finish}`.trim();
  if (!driver.points) return `Raced ${held === 1 ? "once" : raced === held ? `all ${held}` : `${raced} of the ${held}`} without a point. ${finish}`.trim();
  if (raced === held && driver.points >= 30) {
    // The race after which he stood furthest from where he ended
    let far = { by: 0, race: -1, place: 0 };
    for (let i = 2; i < run - 1; i++) {
      if (others.some((o) => o.after[i] === after[i])) continue;
      const then = 1 + others.filter((o) => o.after[i] > after[i]).length;
      const by = Math.abs(then - driver.place);
      if (by >= far.by) far = { by, race: i, place: then };
    }
    if (far.by >= 4) return `${ordinal(far.place)} after ${far.race + 1} races, ${place} ${end}.`;
  }
  const wins = ended.flatMap((e, i) => (e === "1" ? [races[i]] : []));
  const won = wins.at(-1);
  // The line over it says "1 win"
  if (won && wins.length === 1) return `The win came ${at(won)}, on ${won.day}.`;
  if (won) return `His last win ${over ? "of the year " : ""}was the ${won.name}, on ${won.day}.`;
  return finish || `Raced in ${raced} of the ${held}.`;
}

/** Two drivers by their places in the list of everybody */
export type Two = readonly [left: number, right: number];

/** Two more pairs to weigh: the closest two among the front half who aren't on the scales, and a pair of team-mates. */
export function offersOf(racers: Racer[], on: Two): { close: Two | null; mates: Two | null } {
  const up = new Set<number>(on);
  const scored = racers.flatMap((r, i) => (r.driver.points > 0 ? [i] : []));
  const gap = ([x, y]: Two) => racers[x].driver.points - racers[y].driver.points;
  let close: Two | null = null;
  for (let i = 0; i + 1 < scored.length && i < 12; i++) {
    const two: Two = [scored[i], scored[i + 1]];
    if (up.has(two[0]) && up.has(two[1])) continue;
    if (!close || gap(two) < gap(close)) close = two;
  }
  // The one ahead of the two and his team-mate, else the first two of one team who aren't both up there or offered already. A stand-in
  // had the other one's car, not a car beside his
  const together = (x: Racer, y: Racer) => x.teams.some((team, i) => team === y.teams[i] && x.there[i] && y.there[i]);
  const taken = (j: number, k: number) => (up.has(j) && up.has(k)) || (close !== null && close.includes(j) && close.includes(k));
  const mateOf = (k: number) =>
    racers.findIndex((r, j) => j !== k && r.driver.team === racers[k].driver.team && together(r, racers[k]) && !taken(j, k));
  const from = [Math.min(...on), ...racers.keys()].find((k) => mateOf(k) >= 0);
  return { close, mates: from === undefined ? null : [from, mateOf(from)] };
}

/** The race that settled it, for the dial: which one (counted from 1) and what to say of it. */
export function tipOf({ tables, over }: Season, a: Racer, b: Racer): { race: number; words: string } {
  const run = tables.length;
  const { up, down, by } = standing(a, b, run);
  if (!by) return { race: 0, words: over ? "level at the end" : "level so far" };
  const race = aheadFrom(up, down);
  if (race === 1) return { race, words: `ahead of ${last(down)} ${over ? "all year" : "so far"}` };
  return { race, words: over ? "tipped for good" : "in front since" };
}
