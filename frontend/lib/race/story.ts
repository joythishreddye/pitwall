/**
 * What the flag shows and says about a race, by rules on its lap data. Every sentence states what the laps show; none
 * gives a reason, because the data has none.
 */
import { between, neverStarted, startPlace, type Car, type Compound, type Pause, type RaceLaps } from "./laps";

/** What the flag draws: one car's place by lap (0 is the start), or the seconds between two cars. */
export type View =
  | { kind: "drive"; driver: string; from: number; to: number; stop?: number }
  | { kind: "gap"; drivers: [string, string]; from: number; to: number };

export interface Mark {
  lap: number;
  text: string;
}

export interface Story {
  view: View;
  headline: string;
  line: string;
  marks: Mark[];
}

export interface Answer {
  key: string;
  question: string;
  answer: string;
  view: View;
}

const TYRES: Record<Compound, string> = {
  S: "soft tyres",
  M: "medium tyres",
  H: "hard tyres",
  I: "intermediate tyres",
  W: "wet tyres",
  U: "new tyres",
  T: "new tyres",
};

/** A winning margin under this many seconds is a race's story by itself */
const CLOSE_S = 2;
/** The lead changing hands in the last fifth of a race is a late change */
const LATE = 0.8;
/** Places gained that make the winner's climb the story, and another car's */
const WINNERS_CLIMB = 5;
const OTHERS_CLIMB = 12;
/** The fewest laps a gap is drawn over */
const FIGHT_LAPS = 8;

export function ordinal(n: number): string {
  const v = Math.abs(n) % 100;
  const suffix = v >= 11 && v <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" }[v % 10] ?? "th");
  return `${n}${suffix}`;
}

const s1 = (v: number) => `${Math.abs(v).toFixed(1)} seconds`;
const s3 = (v: number) => `${Math.abs(v).toFixed(3)} seconds`;
const list = (v: string[]) => (v.length < 2 ? (v[0] ?? "") : `${v.slice(0, -1).join(", ")} and ${v[v.length - 1]}`);
const laps = (n: number) => `${n} ${n === 1 ? "lap" : "laps"}`;

export function pauseAt(race: RaceLaps, lap: number, ...cars: Car[]): Pause | null {
  const held = cars.flatMap((c) => c.held).find((h) => h.lap === lap);
  if (held) return held.pause;
  const on = race.pauses.filter((p) => lap >= p.from && lap <= p.to);
  return on.find((p) => p.kind === "red") ?? on[0] ?? null;
}

/** The lap a car took the lead it kept to the end: 0 when it led from the start, null when it didn't win. */
export function tookLead(race: RaceLaps, car: Car): number | null {
  if (race.leaders[race.laps] !== car.code) return null;
  let lap = race.laps;
  while (lap > 0 && race.leaders[lap - 1] === car.code) lap--;
  return lap;
}

const near = (lap: number) => (at: number) => at === lap || at === lap - 1;
/** In the pit lane on that lap or the one before, for tyres or only through it. */
const inPitsNear = (car: Car, lap: number) => car.stops.map((s) => s.lap).concat(car.passes).some(near(lap));

/** A winner who crossed the line behind another car: how the result came to stand, or null for any other winner. */
function byResult(race: RaceLaps, winner: Car): string | null {
  const road = race.by[race.leaders[race.laps]];
  if (!road || road === winner) return null;
  const margin = race.cars[1]?.gaps[race.laps];
  if (road.disqualified) {
    return `${road.last} crossed the line first and was disqualified. ${winner.last} won${margin == null ? "" : ` by ${s3(margin)} from ${race.cars[1].last}`}.`;
  }
  return `${road.last} crossed the line first. The official result puts ${winner.last} ahead${margin == null ? "" : ` by ${s3(margin)}`}.`;
}

/** What the car in front did, for a lead that came without passing it on the road */
const GAVE_WAY = { retired: "was out", stopped: "stopped", through: "went through the pit lane" };

/**
 * How the lead came at `lap`: a car still running and not in the pits was passed on the road. Null when no stop is known,
 * and on a lap the race was stopped on: the laps don't show how it came there (Mugello 2020).
 */
function leadFrom(race: RaceLaps, lap: number): { car: Car; how: "past" | keyof typeof GAVE_WAY } | null {
  const car = race.by[race.leaders[lap - 1]];
  if (!car) return null;
  if (car.laps < lap) return { car, how: "retired" };
  if (!race.stops) return null;
  if (car.stops.some((s) => near(lap)(s.lap))) return { car, how: "stopped" };
  // A lap the whole field went through the pit lane on cost nobody a place (Spa 2018: Vettel passed Hamilton on the road)
  if (car.passes.some((l) => near(lap)(l) && !race.led.includes(l))) return { car, how: "through" };
  return race.pauses.some((p) => p.kind === "red" && lap >= p.from && lap <= p.to) ? null : { car, how: "past" };
}

/** The first lap both cars ran with their last tyres on, clear of any stoppage. */
function lastRun(race: RaceLaps, a: Car, b: Car): number {
  const stops = [...a.stops, ...b.stops].map((s) => s.lap + 1);
  const reds = race.pauses.filter((p) => p.kind === "red").map((p) => p.to + 1);
  return Math.max(1, Math.min(race.laps - FIGHT_LAPS, Math.max(1, ...stops, ...reds)));
}

/**
 * How much faster `a` was than `b` a lap, over the clean laps they both ran, or null under five of them. Null too when a
 * safety car may have closed the gap and nobody logged it (Bahrain 2022: 1.33 seconds a lap, all of it behind one).
 */
export function pace(race: RaceLaps, a: Car, b: Car, from: number, to: number): { perLap: number; from: number; to: number } | null {
  if (!race.control) return null;
  const clean: number[] = [];
  const took = (c: Car, n: number) => c.clock[n] - c.clock[n - 1];
  const usual = a.clock.slice(1).map((_, i) => took(a, i + 1)).sort((x, y) => x - y)[Math.floor(a.laps / 2)];
  // The slow laps round to a standing restart (Monaco 2026, lap 70)
  const restarting = (n: number) => race.pauses.some((p) => p.kind === "red" && n > p.to && n <= p.from + 3) && took(a, n) > 1.3 * usual;
  for (let n = Math.max(2, from); n <= to; n++) {
    if (n > a.laps || n > b.laps || pauseAt(race, n, a, b) || restarting(n) || inPitsNear(a, n) || inPitsNear(b, n)) continue;
    clean.push(n);
  }
  if (clean.length < 5) return null;
  const sum = clean.reduce((t, n) => t + (b.clock[n] - b.clock[n - 1]) - (a.clock[n] - a.clock[n - 1]), 0);
  return { perLap: sum / clean.length, from: clean[0], to: clean[clean.length - 1] };
}

/** Its lowest place once the race was on. */
const lowest = (car: Car) => Math.max(...car.places.slice(1));

/** The deepest a car fell around one of its own stops: the lap it was lowest and the place, for a drop of two or more. */
function dropAfterStop(car: Car): { lap: number; place: number; stop: number } | null {
  let best: { lap: number; place: number; stop: number; drop: number } | null = null;
  for (const { lap } of car.stops) {
    const before = car.places[lap - 1];
    for (let n = lap; n <= Math.min(lap + 2, car.places.length - 1); n++) {
      const drop = car.places[n] - before;
      if (drop >= 2 && (!best || drop > best.drop)) best = { lap: n, place: car.places[n], stop: lap, drop };
    }
  }
  return best && { lap: best.lap, place: best.place, stop: best.stop };
}

function marksOf(race: RaceLaps, car: Car): Mark[] {
  const found: Mark[] = [];
  const took = tookLead(race, car);
  if (took) {
    const from = leadFrom(race, took);
    const before = car.places.slice(0, took).includes(1);
    found.push({ lap: took, text: from?.how === "past" ? `Past ${from.car.last}` : before ? "Back in front" : "Into the lead" });
  }
  const drop = dropAfterStop(car);
  if (drop) found.push({ lap: drop.lap, text: `${ordinal(drop.place)} after the stop` });
  const first = race.leaders.findIndex((c, lap) => lap > 0 && c === car.code);
  if (first > 0 && car.places[0] > 1) found.push({ lap: first, text: first === took ? "Into the lead" : "First lead" });
  if (took === null) {
    const best = Math.min(...car.places.slice(1));
    if (best < car.places[0]) found.push({ lap: car.places.indexOf(best, 1), text: `Up to ${ordinal(best)}` });
    const ten = car.places.findIndex((p, lap) => lap > 0 && p <= 10);
    if (car.places[0] > 10 && ten > 0 && best < 10) found.push({ lap: ten, text: "Into the top ten" });
  }
  // The most telling come first; one too close to those already up (or to the ends) stays off the picture
  const room = race.laps * 0.13;
  const kept: Mark[] = [];
  for (const m of found) {
    if (kept.length < 3 && m.lap > race.laps * 0.06 && m.lap < race.laps && kept.every((k) => Math.abs(k.lap - m.lap) >= room)) kept.push(m);
  }
  return kept.sort((a, b) => a.lap - b.lap);
}

const drive = (race: RaceLaps, car: Car): View => ({ kind: "drive", driver: car.code, from: 0, to: Math.max(1, Math.min(race.laps, car.laps)) });
/** The gap between two cars to the flag; a race of one lap has no gap to follow, so it's the first car's race. */
const fight = (race: RaceLaps, a: Car, b: Car, from: number): View => {
  const to = Math.min(race.laps, a.laps, b.laps);
  return from < to ? { kind: "gap", drivers: [a.code, b.code], from, to } : drive(race, a);
};

function fromWhere(car: Car): string {
  return car.fromPits ? "the pit lane" : car.start === 1 ? "pole" : ordinal(car.start);
}

/** "Past Russell on lap 50", "In front for good from lap 18, when Norris stopped". */
function leadLine(race: RaceLaps, took: number, ofLaps = false): string {
  const from = leadFrom(race, took);
  const lap = `lap ${took}${ofLaps ? ` of ${race.laps}` : ""}`;
  if (!from) return `In front for good from ${lap}`;
  if (from.how === "past") return `Past ${from.car.last} on ${lap}`;
  return `In front for good from ${lap}, when ${from.car.last} ${GAVE_WAY[from.how]}`;
}

/** The same as a whole sentence, for the answers. */
function leadSentence(race: RaceLaps, car: Car, took: number): string {
  const from = leadFrom(race, took);
  if (!from) return `${car.last} was in front for good from lap ${took}`;
  if (from.how === "past") return `${car.last} went past ${from.car.last} on lap ${took}`;
  return `${car.last} was in front for good from lap ${took}, when ${from.car.last} ${GAVE_WAY[from.how]}`;
}

/** The race's story: which picture the flag opens on, and the words under it. */
export function storyOf(race: RaceLaps): Story {
  const winner = race.cars[0];
  const second = race.cars[1];
  const took = tookLead(race, winner);
  const margin = second?.gaps[race.laps] ?? null;
  const clear = margin === null ? "" : `${s3(margin)} clear at the flag`;
  const tail = clear ? `, and ${clear}.` : ".";
  const result = byResult(race, winner);

  // A race stopped for good before anybody raced (Belgium 2021)
  if (race.laps === 1) {
    return {
      view: drive(race, winner),
      headline: `${winner.last} wins from ${fromWhere(winner)}.`,
      line: `Only one lap counted${second && margin !== null ? `, with ${second.last} ${s3(margin)} back` : ""}.`,
      marks: [],
    };
  }
  // 1. The winner came from well down the grid
  if (winner.start - 1 >= WINNERS_CLIMB) {
    return {
      view: drive(race, winner),
      headline: `${winner.last} wins from ${fromWhere(winner)}.`,
      line: result ?? `${took ? leadLine(race, took) : "In front from the first lap"}${tail}`,
      marks: marksOf(race, winner),
    };
  }
  if (second && margin !== null) {
    const from = lastRun(race, winner, second);
    // 2. The lead changed hands late, on the road, between the first two (a lead lost for a lap to a stop isn't a change)
    if (took && took > race.laps * LATE && race.leaders[took - 1] === second.code && leadFrom(race, took)?.how === "past") {
      return {
        view: fight(race, winner, second, Math.min(from, Math.max(1, took - FIGHT_LAPS))),
        headline: `${winner.last} wins it on lap ${took}.`,
        line: `${leadLine(race, took, true)}${tail}`,
        marks: [],
      };
    }
    // 3. The first two finished almost together
    if (margin < CLOSE_S) {
      const gaps = Array.from({ length: race.laps - from + 1 }, (_, i) => between(second, winner, from + i) ?? 0);
      const ahead = gaps.every((g) => g >= 0);
      const most = Math.max(...gaps);
      // Close all the way since the winner led for good, or only by the end (Brazil 2018: 5.8 seconds, then 1.5)
      const close = gaps.slice(Math.max(0, (took ?? from) - from)).every((g) => g >= 0 && g < 5);
      return {
        view: fight(race, winner, second, from),
        headline: `${winner.last} wins by ${s3(margin)}.`,
        line: ahead
          ? most > 5
            ? `${second.last} was ${s1(most)} back on lap ${from + gaps.indexOf(most)}, and right behind at the flag.`
            : `From lap ${from} to the flag, ${second.last} was never more than ${s1(Math.ceil(most * 10) / 10)} behind.`
          : result ?? `${took ? leadLine(race, took) : "In front from the start"}, with ${second.last} ${close ? "close" : "right"} behind ${close ? "to" : "at"} the flag.`,
        marks: [],
      };
    }
  }
  // 4. Somebody else came through the field to the podium
  const climber = race.cars.slice(1, 3).find((c) => c.start - c.finish >= OTHERS_CLIMB);
  if (climber) {
    return {
      view: drive(race, climber),
      headline: `${climber.last}, ${climber.fromPits ? "pit lane" : ordinal(climber.start)} to ${ordinal(climber.finish)}.`,
      line: `${winner.last} won from ${fromWhere(winner)}${margin === null ? "" : `, ${s3(margin)} ahead of ${second.last}`}.`,
      marks: marksOf(race, climber),
    };
  }
  const headline = `${winner.last} wins from ${fromWhere(winner)}.`;
  // 5. The winner lost the lead and came back to it
  if (took && lowest(winner) >= 4) {
    return { view: drive(race, winner), headline, line: `${leadLine(race, took)}${tail}`, marks: marksOf(race, winner) };
  }
  // 6. The winner was in charge: how far ahead, lap by lap
  const led = race.leaders.slice(1).filter((c) => c === winner.code).length;
  const everyLap = led === race.laps;
  const line = everyLap
    ? `All ${race.laps} laps from ${fromWhere(winner)}${second && margin !== null ? `, with ${second.last} ${s3(margin)} back at the flag` : ""}.`
    : result ?? `${took ? leadLine(race, took) : `In front for ${led} of ${race.laps} laps`}${tail}`;
  return {
    view: second && margin !== null && second.laps >= race.laps ? fight(race, winner, second, 1) : drive(race, winner),
    headline: everyLap ? `${winner.last} leads every lap.` : headline,
    line,
    marks: second && margin !== null ? [] : marksOf(race, winner),
  };
}

const TOLD: Record<Pause["kind"], string> = { sc: "The safety car was out", vsc: "The virtual safety car was out", red: "The race was stopped" };

/** With no race control the lap times show a stoppage to within a lap or so. */
function stoppedHere({ inferred, minutes }: Pause): string {
  const long = minutes ? ` for about ${minutes} minutes` : "";
  return inferred ? `The race was stopped around this lap${long && `,${long}`}.` : `The race was stopped${long}.`;
}

/** "Gasly went through the pit lane on the same tyres", or with the whole field, or only how quickly where nobody logged the tyres. */
const passedThrough = (race: RaceLaps, car: Car, lap: number) =>
  `${car.last} went through the pit lane ${race.led.includes(lap) ? "with the whole field" : car.noTyres ? "quicker than a stop takes" : "on the same tyres"}`;

/** One line for the lap under the reader's hand, on one car's race. */
export function driveLine(race: RaceLaps, car: Car, lap: number): string {
  if (neverStarted(car.status, car.laps)) return `${car.last} didn't start.`;
  if (lap <= 0) {
    const first = race.by[race.leaders[0]];
    const where = car.fromPits ? "from the pit lane" : ordinal(car.start);
    return first && first !== car ? `${car.last} started ${where}. ${first.last} started first.` : car.start === 1 || car.fromPits ? `${car.last} started first.` : `${car.last} started ${where}, first of the cars that took part.`;
  }
  const n = Math.min(lap, car.laps);
  if (car.out && n === car.laps && car.status === "Disqualified") return `${car.last} was disqualified after ${laps(car.laps)}.`;
  if (car.out && n === car.laps) return car.laps ? `${car.last} was out after ${laps(car.laps)}.` : `${car.last} was out on the first lap.`;
  if (car.disqualified && n === car.laps) return `${car.last} crossed the line ${ordinal(car.places[n])} and was disqualified.`;
  if (n === car.laps && n < race.laps) return `${car.last} finished ${ordinal(car.finish)}, ${laps(race.laps - n)} down.`;
  const place = car.places[n];
  const was = (n === 1 && startPlace(car)) || car.places[n - 1];
  const pause = pauseAt(race, n, car);
  if (pause?.kind === "red") return `${stoppedHere(pause)} ${car.last} was ${ordinal(place)}.`;
  const stop = car.stops.find((s) => s.lap === n);
  if (stop) return `${car.last} stopped${stop.to ? ` for ${TYRES[stop.to]}` : ""} and was ${ordinal(place)} at the line.`;
  if (car.passes.includes(n)) return `${passedThrough(race, car, n)} and was ${ordinal(place)} at the line.`;
  if (n === race.laps) {
    if (car.finish === 1) return `${car.last} won${race.cars[1]?.gaps[n] != null ? ` by ${s3(race.cars[1].gaps[n] as number)}` : ""}.`;
    return `${car.last} finished ${ordinal(car.finish)}.`;
  }
  const gap = car.gaps[n];
  const leader = race.by[race.leaders[n]];
  const status = pause ? ` ${TOLD[pause.kind]}.` : "";
  if (place === 1) {
    if (race.leaders[n - 1] !== car.code) {
      const from = leadFrom(race, n);
      if (from?.how === "past") return `${car.last} took the lead from ${from.car.last}.${status}`;
      return `${car.last} took the lead${from ? ` when ${from.car.last} ${GAVE_WAY[from.how]}` : ""}.${status}`;
    }
    const next = race.cars.find((c) => c.places[n] === 2);
    return `${car.last} led${next?.gaps[n] != null ? `, ${s1(next.gaps[n] as number)} ahead of ${next.last}` : ""}.${status}`;
  }
  const behind = gap !== null && leader ? `, ${s1(gap)} behind ${leader.last}` : "";
  const pits = n === 1 && car.fromPits;
  if (pits || (was !== undefined && place < was)) {
    // Nobody knows the order of the cars in the pit lane
    const passed = race.cars.filter((c) => c !== car && c.places[n - 1] < car.places[n - 1] && c.places[n] > place && !(pits && c.fromPits)).map((c) => c.last);
    const who = passed.length && passed.length <= 3 ? ` Ahead of ${list(passed)} now.` : "";
    return `${pits ? "From the pit lane" : `Up from ${ordinal(was)}`} to ${ordinal(place)}${behind}.${who}`;
  }
  if (was !== undefined && place > was) return `Down from ${ordinal(was)} to ${ordinal(place)}${behind}.${status}`;
  return `${car.last} was ${ordinal(place)}${behind}.${status}`;
}

/** What a reading says beside a car's place: its gap to the leader, or nothing when that isn't known. */
export function behindAt(race: RaceLaps, car: Car, lap: number, digits: number): string {
  const gap = car.gaps[lap];
  if (gap !== null && gap > 0) return `+${gap.toFixed(digits)} s`;
  // The last place is the official one: the winner may have crossed the line second
  const place = lap === car.laps && !car.out && !car.disqualified ? car.finish : car.places[lap];
  if (place !== 1) return "";
  return lap === race.laps && car.finish === 1 ? "Winner" : "Leading";
}

/** One line for the lap under the reader's hand, on the gap between two cars. */
export function gapLine(race: RaceLaps, a: Car, b: Car, lap: number): string {
  const pause = pauseAt(race, lap, a, b);
  if (pause?.kind === "red") return stoppedHere(pause);
  const g = between(b, a, lap);
  if (g === null) {
    // The order without the seconds, where a lap time is only an estimate
    const [x, y] = [a.places[lap], b.places[lap]];
    return x && y ? `${(x < y ? a : b).last} was ahead of ${(x < y ? b : a).last}.` : `Lap ${lap}.`;
  }
  const [front, back] = g >= 0 ? [a, b] : [b, a];
  for (const car of [back, front]) {
    const stop = car.stops.find((s) => s.lap === lap);
    if (stop) return `${car.last} stopped${stop.to ? ` for ${TYRES[stop.to]}` : ""}. ${front.last} was ${s1(g)} ahead at the line.`;
    if (car.passes.includes(lap)) return `${passedThrough(race, car, lap)}. ${front.last} was ${s1(g)} ahead at the line.`;
  }
  if (lap === race.laps && front.places[lap] > back.places[lap]) {
    return `${back.last} crossed the line first. The official result puts ${front.last} ahead by ${s1(g)}.`;
  }
  const before = lap > 1 ? between(b, a, lap - 1) : null;
  if (before !== null && before * g < 0) return `${front.last} went ahead of ${back.last}, by ${s1(g)}.`;
  const status = pause ? ` ${TOLD[pause.kind]}.` : "";
  return `${front.last} was ${s1(g)} ahead of ${back.last}.${status}`;
}

/** What a car with no stop did for tyres, or null when that isn't known. */
function noStop(race: RaceLaps, car: Car): "none" | "red" | null {
  if (!race.stops || car.passes.length) return null;
  const red = race.pauses.find((p) => p.kind === "red");
  if (!red) return "none";
  return car.redTyres && !red.inferred ? "red" : null;
}

/** The place a car held at the milestones of its race, in words. */
function drivenIn(race: RaceLaps, car: Car): string {
  const parts: string[] = [];
  const took = tookLead(race, car);
  const first = race.leaders.findIndex((c, lap) => lap > 0 && c === car.code);
  const start = `${car.last} started ${car.fromPits ? "from the pit lane" : car.start === 1 ? "on pole" : ordinal(car.start)}`;
  const one = car.places[1];
  if (took === 0) {
    const second = race.cars[1];
    const gaps = (second?.gaps ?? []).slice(1).map((g, i) => ({ g: g ?? Infinity, lap: i + 1 }));
    const near = gaps.reduce((a, b) => (b.g < a.g ? b : a), { g: Infinity, lap: 0 });
    parts.push(`${start} and led ${race.laps === 1 ? "the one lap that counted" : `all ${race.laps} laps`}.`);
    const none = noStop(race, car);
    if (car.stops.length) parts.push(`${car.stops.length === 1 ? "The only stop was" : "The stops were"} on ${car.stops.length === 1 ? "lap" : "laps"} ${list(car.stops.map((s) => String(s.lap)))}, without losing the lead.`);
    else if (none) parts.push(none === "red" ? "The tyres were changed only under the red flag." : "There was no stop.");
    if (near.lap && near.lap < race.laps) parts.push(`${second.last} was closest on lap ${near.lap}, ${s1(near.g)} back.`);
    if (second?.gaps[race.laps] != null) parts.push(`It was ${s3(second.gaps[race.laps] as number)} at the flag.`);
    return parts.join(" ");
  }
  parts.push(one === undefined ? `${start}.` : one === startPlace(car) ? `${start} and was still ${ordinal(one)} after the first lap.` : `${start} and was ${ordinal(one)} after the first lap.`);
  const mid = [Math.round(race.laps * 0.12), Math.round(race.laps * 0.25)].find((n) => car.places[n] < one - 2 && n < (first > 0 ? first : race.laps));
  if (mid) parts.push(`By lap ${mid} it was ${ordinal(car.places[mid])}.`);
  if (first > 1 && first !== took) parts.push(`The first lead came on lap ${first}.`);
  const drop = dropAfterStop(car);
  if (drop) parts.push(`The stop on lap ${drop.stop} cost places, down to ${ordinal(drop.place)}.`);
  if (took) parts.push(`${leadSentence(race, car, took)}${race.cars[1]?.gaps[race.laps] != null ? `, then ${s3(race.cars[1].gaps[race.laps] as number)} clear at the flag` : ""}.`);
  else if (car.finish === 1) parts.push(byResult(race, car) ?? "");
  else if (car.out) parts.push(`The race ended there after ${laps(car.laps)}.`);
  else if (car.finish > 1) {
    const best = Math.min(...car.places.slice(1));
    if (best < car.finish && best > 1) parts.push(`The best place on the way was ${ordinal(best)}, on lap ${car.places.indexOf(best, 1)}.`);
    parts.push(`The finish was ${ordinal(car.finish)}.`);
  }
  return parts.join(" ");
}

/** "lap 27, before the red flag": the lap of a stop, saying so when tyres could still be changed in a stoppage after it. */
function stopLap(race: RaceLaps, lap: number): string {
  const red = race.pauses.find((p) => p.kind === "red" && p.from >= lap);
  return `lap ${lap}${red ? `, before ${red.inferred ? "the race was stopped" : "the red flag"}` : ""}`;
}

function beaten(race: RaceLaps, winner: Car, second: Car): string {
  const parts: string[] = [];
  const from = lastRun(race, winner, second);
  const last = [...winner.stops].reverse()[0];
  const theirs = [...second.stops].reverse()[0];
  if (last) {
    const lap = Math.min(last.lap + 1, race.laps);
    const g = between(winner, second, lap);
    const back = g === null ? "" : g > 0 ? `, and was ${s1(g)} behind ${second.last} a lap later` : `, and was ${s1(g)} ahead of ${second.last} a lap later`;
    if (theirs?.lap === last.lap) parts.push(`Both last stopped on ${stopLap(race, last.lap)}${back.replace(", and was", `, and ${winner.last} was`)}.`);
    else parts.push(`${winner.last} last stopped on ${stopLap(race, last.lap)}${last.to ? `, for ${TYRES[last.to]}` : ""}${back}.`);
  }
  if (theirs) {
    if (theirs.lap !== last?.lap) parts.push(`${second.last} last stopped on ${stopLap(race, theirs.lap)}.`);
  } else if (last) {
    const none = noStop(race, second);
    if (none) parts.push(`${second.last} ${none === "red" ? "changed tyres only under the red flag" : "didn't stop"}.`);
  }
  const took = tookLead(race, winner);
  const until = took && took > from + 4 ? took - 1 : race.laps;
  const p = pace(race, winner, second, from, until);
  if (p && Math.abs(p.perLap) >= 0.05) {
    const faster = p.perLap > 0 ? winner : second;
    parts.push(`From lap ${p.from} to lap ${p.to}, ${faster.last} was ${Math.abs(p.perLap).toFixed(2)} seconds a lap faster.`);
  }
  if (took) parts.push(`${leadSentence(race, winner, took)}.`);
  else parts.push(byResult(race, winner) ?? `${winner.last} led all the way.`);
  return parts.join(" ");
}

/** On which laps the race was stopped, for how long, and what that let the cars do. */
function stoppedWhen(race: RaceLaps, reds: Pause[]): string {
  const [red] = reds;
  const times = reds.length === 2 ? "Twice" : `${reds.length} times`;
  const long = (p: Pause) => (p.minutes ? ` for about ${p.minutes} minutes` : "");
  if (red.inferred) {
    const when = "when nearly every car took over ten minutes for a lap";
    return reds.length > 1 ? `${times}, ${when}: around laps ${list(reds.map((p) => String(p.inferred)))}.` : `Around lap ${red.inferred}, ${when}.`;
  }
  const change = reds[reds.length - 1].ended ? "The race didn't start again after that." : "Everyone still running could change tyres while they waited.";
  if (reds.length > 1) return `${times}, each with a red flag: ${list(reds.map((p) => `on lap ${p.shown ?? p.from}${long(p)}`))}. ${change}`;
  const before = race.cars.filter((c) => c.out && c.laps < red.from).map((c) => c.last);
  const gone = before.length && before.length < 4 ? ` ${list(before)} ${before.length > 1 ? "were" : "was"} already out.` : "";
  return `On lap ${red.shown ?? red.from}, with a red flag${red.minutes ? ` that lasted about ${red.minutes} minutes` : ""}.${gone} ${change}`;
}

/** The questions a race offers, each answered from its laps and drawn on the flag. */
export function answersOf(race: RaceLaps): Answer[] {
  const out: Answer[] = [];
  const winner = race.cars[0];
  const second = race.cars[1];
  const margin = second?.gaps[race.laps] ?? null;
  const story = storyOf(race);
  if (second && margin !== null) {
    out.push({
      key: "beat",
      question: `How did ${winner.last} beat ${second.last}?`,
      answer: beaten(race, winner, second),
      view: fight(race, winner, second, story.view.kind === "gap" ? story.view.from : lastRun(race, winner, second)),
    });
  }
  out.push({
    key: "how",
    question: `How did ${winner.last} win from ${fromWhere(winner)}?`,
    answer: drivenIn(race, winner),
    view: drive(race, winner),
  });
  const reds = race.pauses.filter((p) => p.kind === "red");
  if (reds.length)
    out.push({
      key: "stopped",
      question: "When was the race stopped?",
      answer: `${stoppedWhen(race, reds)} The timing data doesn't say why it was stopped.`,
      view: { ...drive(race, winner), stop: reds[0].from } as View,
    });
  const climber = race.cars.filter((c) => !c.out && !c.disqualified).reduce<Car | null>((a, b) => (!a || b.start - b.finish > a.start - a.finish ? b : a), null);
  if (climber && climber !== winner && climber.start - climber.finish >= 2) {
    out.push({
      key: "climb",
      question: "Who gained the most places?",
      answer: `${climber.last}, up ${climber.start - climber.finish} places. ${drivenIn(race, climber)}`,
      view: drive(race, climber),
    });
  }
  if (second && margin !== null) {
    const from = Math.max(1, race.laps - 7);
    const five = race.laps > 5 ? between(second, winner, race.laps - 5) : null;
    out.push({
      key: "close",
      question: "How close was it at the end?",
      answer:
        `${s3(margin)} ${byResult(race, winner) ? "in the official result" : "at the flag"}, ${winner.last} from ${second.last}.` +
        (five === null
          ? ""
          : five >= 0
            ? ` With five laps to go the gap was ${s1(five)}.`
            : ` With five laps to go ${second.last} was still ${s1(five)} ahead.`),
      view: fight(race, winner, second, from),
    });
  }
  return out;
}
