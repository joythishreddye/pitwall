/**
 * A race lap by lap, worked out from its replay file (public/replays/<season>/<round>.json): every car's place and gap at
 * the end of each lap, who led, and what stopped or slowed the race.
 */

export type Compound = "S" | "M" | "H" | "I" | "W" | "U" | "T";

/** One set of tyres: its first and last lap, the compound, and how many laps it had done before */
type Stint = [number, number, Compound, number];

/** A visit to the pit lane: the lap it came in, and the seconds it spent there when somebody timed them */
type Stop = { lap: number; dur: number | null };

export interface ReplayDriver {
  code: string;
  name: string;
  last: string;
  team: string;
  teamId: string;
  number: string;
  pos: number;
  /** 0 is a start from the pit lane */
  grid: number;
  status: string;
  laps: number;
  /** The official race time in seconds over the car's own laps, or null when it has none */
  raceTime: number | null;
  laptimes: number[];
  stops: Stop[];
  /** [first lap, last lap, compound, the tyres' age at the start] */
  stints: Stint[];
}

export interface ReplayEvent {
  t: number;
  lap: number | null;
  kind: string;
  msg: string;
}

export interface Replay {
  season: number;
  round: number;
  race: string;
  circuit: string;
  circuitId: string;
  date: string;
  laps: number;
  drivers: ReplayDriver[];
  rc: ReplayEvent[];
  /** Laps whose time is an estimate, since the source has another car's (Bahrain 2018) */
  checks?: { estimatedLaps?: { code: string; lap: number }[] };
}

export interface Car {
  code: string;
  name: string;
  last: string;
  teamId: string;
  /** Its official place on the grid, which can have gaps; a car from the pit lane starts behind every car on it */
  start: number;
  fromPits: boolean;
  /** Its official finishing place */
  finish: number;
  status: string;
  /** Laps it completed */
  laps: number;
  /** Stopped before the end, or never started */
  out: boolean;
  /** Drove to the end, and lost its place in the result to a disqualification */
  disqualified: boolean;
  /** Its place at the end of each lap it completed; index 0 is the start */
  places: number[];
  /** Seconds behind the leader at the end of each lap; null on the grid and while a stoppage bunches the field */
  gaps: (number | null)[];
  /** Seconds from lights out to the end of each lap; index 0 is 0 */
  clock: number[];
  /** Stops for tyres or a long repair (a stop under a red flag isn't one): the lap it came in, and the tyres before and
   *  after. `to` is null when they weren't changed, or nobody knows what they were */
  stops: { lap: number; from: Compound | null; to: Compound | null }[];
  /** Laps it went through the pit lane with no real stop: a penalty, a quick repair, or the whole field led that way */
  passes: number[];
  /** Nobody logged its tyres, so a pass of its own is only known to be quicker than the race's usual stop */
  noTyres: boolean;
  /** Laps before a stoppage's own on which it waited that stoppage out, being laps down */
  held: { lap: number; pause: Pause }[];
  /** It's known to have changed tyres while a red flag stopped the race */
  redTyres: boolean;
}

export interface Pause {
  kind: "sc" | "vsc" | "red";
  /** The laps it touched, the first and the last */
  from: number;
  to: number;
  /** A red flag's length, to the minute: null when nobody timed the wait */
  minutes: number | null;
  /** A red flag's moment, or the start of the winner's wait when nobody logged it: seconds from lights out */
  at?: number;
  /** The race never started again: the result went back to an earlier lap */
  ended?: boolean;
  /** The lap it was shown on, when that's past the last one that counts */
  shown?: number;
  /** Nobody kept race control's messages: this lap, when nearly every car took over ten minutes, shows the stoppage */
  inferred?: number;
}

export interface RaceLaps {
  laps: number;
  /** In finishing order */
  cars: Car[];
  by: Record<string, Car>;
  /** Who led at the end of each lap; index 0 is whoever started first */
  leaders: string[];
  pauses: Pause[];
  /** Laps on which every running car came through the pit lane, led by the safety car */
  led: number[];
  /** Its stops are known. Nobody's means the source has none, so no car is said to have stopped or not */
  stops: boolean;
  /** Race control's messages are known. Without them nobody can tell the laps behind a safety car from racing laps */
  control: boolean;
  /** Only its start and finish are known, nothing between them (endsOnly) */
  ends: boolean;
}

/** A stop around a red flag longer than this was the stoppage itself */
const RED_STOP_S = 300;

/** Longer than any pass through a pit lane or change of tyres: a repair, a stop even on the tyres the car came in on */
const LONG_STOP_S = 60;

/**
 * Where nobody knows the tyres, a visit this much shorter than the race's usual stop never stood still: a drive-through, or
 * the field led through behind the safety car (91 of 94 such visits in the 2023 to 2026 races kept their tyres).
 */
const DROVE_THROUGH_S = 3;

/**
 * On a lap every running car came through the pit lane, one within this many seconds of the middle visit only drove through:
 * in the 2023 to 2026 races, with the tyres known, the cars that stood still took 4.7 or more. (Australia 2025 lists new
 * sets for a few that came through as fast as the rest: the source's slip.)
 */
const WITH_FIELD_S = 4;
/** Fewer cars than this aren't a field */
const FIELD = 5;

/**
 * A car's second visit in a stoppage, out and in again before the restart, takes this many times the race's usual stop or
 * more (1.4 to 4 in the 2023 to 2026 races); a change of tyres straight after the restart takes about one.
 */
const SECOND_VISIT = 1.35;

/** How far down a car may be and still be told as waiting out the race's stoppage */
const LAPS_DOWN = 5;

/** With no race control to say so, a lap this long was a stoppage when this share of the cars had one */
const STOOD_STILL_S = 600;
const NEARLY_ALL = 0.9;

/** Where the largest of `v` over `least` is, or -1. */
const longest = (v: number[], least: number) => {
  const most = Math.max(...v);
  return most > least ? v.indexOf(most) : -1;
};

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};

/** One lap of one car: when it began and ended, in seconds from lights out, and the car's stops */
type Lap = { lap: number; start: number; end: number; stops: Stop[]; before?: Lap };

const lapsOf = (d: ReplayDriver): Lap[] => {
  let at = 0;
  let before: Lap | undefined;
  return d.laptimes.map((t, i) => (before = { lap: i + 1, start: at, end: (at += t), stops: d.stops, before }));
};

/** The laps the cars were on at a moment of the race. */
const runningAt = (runs: Lap[][], now: number) => runs.flatMap((r) => r.filter((x) => x.start <= now && now < x.end));

/**
 * When the race stood still, from the lap times alone: 2018 to 2022 have no race control messages. A car was on a lap of
 * over ten minutes, and five minutes into it so was nearly every other, whichever lap that was for it: a leader over the
 * line can be a lap further on than the rest. All 13 red flags of 2023 to 2026 show like that, and nothing else does.
 */
function stoodStill(replay: Replay): Pause[] {
  const long = (x: Lap) => x.end - x.start > STOOD_STILL_S;
  const runs = replay.drivers.map(lapsOf);
  const [winner = []] = runs.filter((r) => r.length >= replay.laps).sort((a, b) => a[a.length - 1].end - b[b.length - 1].end);
  // The winner's own laps first, then anyone's: the line crosses the pit lane, and can split one car's wait in two
  const others = runs.filter((r) => r !== winner).flat().sort((a, b) => a.start - b.start);
  const told = new Set<Lap>();
  return [...winner, ...others].filter(long).flatMap((x): Pause[] => {
    const now = x.start + RED_STOP_S;
    // Once the winner is home, a long lap is a car's own repair
    if (now >= winner[winner.length - 1].end) return [];
    const running = runningAt(runs, now);
    const waiting = running.filter(long);
    if (waiting.length < NEARLY_ALL * running.length) return [];
    // The same stoppage, seen from another car: some car's lap was told of already, and so was most cars', or the lap
    // before it, since the line can split a wait. After a lap raced in between, it's another stoppage
    const on = waiting.filter((y) => told.has(y) || (y.before && told.has(y.before)));
    if (waiting.some((y) => told.has(y)) && 2 * on.length > waiting.length) return [];
    waiting.forEach((y) => told.add(y));
    const lap = Math.max(...waiting.map((y) => y.lap)); // the leader's
    const stood = waiting.map((y) => Math.max(...y.stops.map((s) => (Math.abs(s.lap - y.lap) <= 1 ? (s.dur ?? 0) : 0)))).filter((s) => s > RED_STOP_S);
    return [{ kind: "red", inferred: lap, at: x.start, from: Math.max(1, lap - 1), to: Math.min(lap + 1, replay.laps), minutes: stood.length ? Math.round(median(stood) / 60) : null }];
  }).sort((a, b) => a.from - b.from);
}

/** When the winner on the road finished, in seconds from lights out. */
const firstHome = (replay: Replay) =>
  Math.min(...replay.drivers.filter((d) => d.laptimes.length >= replay.laps).map((d) => d.laptimes.reduce((a, b) => a + b, 0)));

function pausesOf(replay: Replay): Pause[] {
  if (!replay.rc.length) return stoodStill(replay);
  const out: Pause[] = [];
  const open: Partial<Record<Pause["kind"], Pause>> = {};
  const lapOf = (e: ReplayEvent) => Math.min(Math.max(e.lap ?? 1, 1), replay.laps);
  const home = firstHome(replay);
  const runs = replay.drivers.map(lapsOf);
  const stood = (x: Lap) => x.end - x.start > RED_STOP_S;
  const mostStood = (now: number) => {
    const running = runningAt(runs, now);
    return now < home && 2 * running.filter(stood).length > running.length;
  };
  const chequered = replay.rc.find((e) => e.kind === "chequered")?.t;
  // One file has no chequered flag (Italy 2023): there a red flag counts up to the first car home, or on a lap past the
  // last one that counts, which only a race stopped for good has
  const over = (e: ReplayEvent) => e.t > (chequered ?? home) && !(chequered === undefined && (e.lap ?? 0) > replay.laps);
  for (const e of replay.rc) {
    // A delayed start isn't a stoppage of the race (Belgium 2025), and nor is a red flag after the finish (Australia 2023)
    if (e.t < 0 || over(e)) continue;
    if (e.kind === "sc" || e.kind === "vsc" || e.kind === "red") {
      const lap = lapOf(e);
      if (e.kind === "red") {
        // Australia 2023 was stopped on lap 55 and again on 57: the second one's laps are its own
        const next = replay.rc.find((x) => x.kind === "red" && x.t > e.t && lapOf(x) > lap);
        // The restart comes the lap after the last one that cars stood still on: the leaders can be a lap further on than
        // the rest (Zandvoort 2023). One car alone was in for a repair, and so was any whose long lap ran while most raced
        const waited = (n: number) => runs.filter((r) => {
          const x = r[n - 1];
          const middle = x ? (x.start + x.end) / 2 : Infinity;
          return middle < (next?.t ?? Infinity) && stood(x) && mostStood(middle);
        }).length > 1;
        const long = [lap + 2, lap + 1].find((n) => n <= replay.laps && (!next || n < lapOf(next)) && waited(n)) ?? lap;
        const waits = replay.drivers.flatMap((d) =>
          d.stops.filter((s) => s.lap >= lap && s.lap <= long && (s.dur ?? 0) > RED_STOP_S).map((s) => s.dur as number),
        );
        out.push({
          kind: "red",
          from: lap,
          to: Math.min(long + 1, replay.laps),
          minutes: waits.length ? Math.round(median(waits) / 60) : null,
          at: e.t,
          ...((e.t >= home || (lap === replay.laps && !replay.rc.some((x) => x.kind === "resume" && x.t > e.t))) && { ended: true }),
          ...((e.lap ?? 0) > replay.laps && { shown: e.lap as number }),
        });
        // A red flag ends the safety car before it
        for (const k of ["sc", "vsc"] as const) {
          const p = open[k];
          if (p) p.to = Math.max(p.from, lap);
          delete open[k];
        }
      } else if (!open[e.kind]) {
        // A safety car takes over from a virtual one that was never called off
        if (e.kind === "sc" && open.vsc) {
          open.vsc.to = Math.max(open.vsc.from, lap);
          delete open.vsc;
        }
        out.push((open[e.kind] = { kind: e.kind, from: lap, to: lap, minutes: null }));
      }
    } else if (e.kind === "sc_end" || e.kind === "vsc_end") {
      const kind = e.kind === "sc_end" ? "sc" : "vsc";
      const p = open[kind];
      if (p) p.to = Math.max(p.from, lapOf(e));
      delete open[kind];
    }
  }
  for (const p of [open.sc, open.vsc]) if (p) p.to = replay.laps;
  return out;
}

/** Whether a car was entered and took no part in the race. The results call some cars that broke down "Withdrew" too. */
export const neverStarted = (status: string, laps: number) => laps === 0 && (status === "Did not start" || status === "Withdrew");

/**
 * Where a car started, as it's told: its official place on the grid, or null from the pit lane. The grid has gaps when
 * cars start from there (Verstappen was 14th of 19 at Spa in 2022), while the lines start on the places without them.
 */
export const startPlace = (car: Car) => (car.fromPits ? null : car.start);

/** The set of tyres a car came in on at a stop on `lap` and the one it left on, where they're known. */
const setsAt = (d: ReplayDriver, lap: number, fresh: 0 | 1) => ({
  // The last one to end there: a set can be listed twice for one lap
  old: d.stints.findLast((x) => x[1] === lap - 1 + fresh),
  // Never the set it started on
  next: d.stints.find((x, i) => i > 0 && x[0] === lap + fresh),
});

/**
 * The laps on which every running car came through the pit lane, each with the middle visit's seconds: the safety car led
 * them past a blocked straight. Not a lap on which half of them or more are known to have changed tyres. One car
 * in ten may have come in and stayed: for over a minute on the source's list or, off it, with a next lap over five minutes
 * longer than theirs, which no car on the track has (Ricciardo at Spa in 2018). A visit listed without its time could be
 * either, so with one the lap isn't counted.
 */
function ledThrough({ drivers, laps }: Replay, fresh: 0 | 1): Map<number, number> {
  const changed = (d: ReplayDriver, lap: number) => {
    const { old, next } = setsAt(d, lap, fresh);
    return next !== undefined && !sameSet(old, next);
  };
  const led = new Map<number, number>();
  for (let lap = 1; lap <= laps; lap++) {
    const visit = (d: ReplayDriver) => d.stops.find((s) => s.lap === lap && s.dur && s.dur <= LONG_STOP_S)?.dur;
    const lapped = drivers.filter((d) => d.laptimes.length >= lap);
    const next = median(lapped.flatMap((d) => d.laptimes[lap] ?? []));
    const stayed = (d: ReplayDriver) => d.stops.some((s) => s.lap === lap && (s.dur ?? 0) > LONG_STOP_S) || (d.laptimes[lap] ?? 0) > next + RED_STOP_S;
    const running = lapped.filter((d) => visit(d) || !stayed(d));
    const visits = running.flatMap((d) => visit(d) ?? []);
    const all = visits.length >= Math.max(FIELD, NEARLY_ALL * lapped.length) && visits.length === running.length;
    if (all && 2 * running.filter((d) => changed(d, lap)).length < running.length) led.set(lap, median(visits));
  }
  return led;
}

/** 0 when the file counts a new set of tyres from the lap of the stop itself, 1 when from the lap after. */
function tyresFrom(replay: Replay): 0 | 1 {
  const starts = (add: number) =>
    replay.drivers.reduce((t, d) => t + d.stops.filter((s) => d.stints.some((x, i) => i > 0 && x[0] === s.lap + add)).length, 0);
  return starts(0) > starts(1) ? 0 : 1;
}

/**
 * Whether a stint went on with the last one's tyres: the same compound, as old as they were by then. A race's first set
 * may be a lap older, the formation lap's; any other difference is another used set (Antonelli, Zandvoort 2025, lap 53).
 */
function sameSet(old: Stint | undefined, next: Stint | undefined): boolean {
  if (!old || !next || old[2] !== next[2]) return false;
  const outBy = next[3] - (old[3] + old[1] - old[0] + 1);
  return (outBy === 0 && next[3] > 0) || (outBy === 1 && old[0] === 1 && next[3] >= 2);
}

/**
 * The laps before a stoppage's own on which a car waited it out, from its clock: the one it was on five minutes after the
 * flag, and a long one beside it, since the line crosses the pit lane and can split a wait in two (Australia 2023).
 */
function heldOn(clock: number[], p: Pause): number[] {
  const now = (p.at ?? 0) + RED_STOP_S;
  const long = (lap: number) => lap > 0 && lap < clock.length && clock[lap] - clock[lap - 1] > RED_STOP_S;
  const on = clock.findIndex((t) => t > now);
  if (!long(on)) return [];
  return [on - 1, on, on + 1].filter((lap) => long(lap) && lap < p.from && clock[lap] > (p.at ?? 0));
}

export function raceLaps(replay: Replay): RaceLaps {
  const n = replay.laps;
  const pauses = pausesOf(replay);
  const reds = pauses.filter((p) => p.kind === "red");
  const stopped = (lap: number) => reds.some((p) => lap >= p.from && lap <= p.to);
  const quick = replay.drivers.flatMap((d) => d.stops.flatMap((s) => (s.dur && s.dur <= LONG_STOP_S ? [s.dur] : [])));
  const usual = median(quick);
  const secondVisit = SECOND_VISIT * (usual || LONG_STOP_S);
  const fresh = tyresFrom(replay);
  const led = ledThrough(replay, fresh);
  // A red flag's own stops are the car's wait, the longest of its long stays in reach, and on the flag's laps a second visit
  // after it. One before the wait is a stop like any other, however long, and so is a quick one after it. When nobody
  // logged the stoppage, a car with no wait on record has no stop under it
  const waitsOf = ({ stops, laptimes }: ReplayDriver) => {
    const end = laptimes.reduce((a, b) => a + b, 0);
    const waits: number[] = [];
    for (const p of reds)
      // Nobody waits out a flag that ends the race, or one shown after the car was out
      waits.push(p.ended || end <= (p.at ?? 0) ? -1 : longest(stops.map((x, i) => (x.lap >= p.from - LAPS_DOWN && x.lap < p.to && !waits.includes(i) ? (x.dur ?? 0) : 0)), RED_STOP_S));
    return waits;
  };
  const underRed = (s: Stop, i: number, waits: number[]) =>
    waits.includes(i) ||
    reds.some((p, k) => {
      const wait = waits[k];
      const during = s.lap >= p.from && s.lap < p.to && (s.dur ?? Infinity) >= secondVisit;
      return during && (wait < 0 ? !p.inferred : i > wait);
    });
  /** When the winner on the road finished: a car whose last lap ended before that never took the flag */
  const flag = firstHome(replay);
  const drivers = [...replay.drivers].sort((a, b) => a.pos - b.pos);
  const behind = Math.max(0, ...drivers.map((d) => d.grid));
  let pits = 0;
  const cars: Car[] = drivers.map((d) => {
    const clock = [0];
    for (const t of d.laptimes) clock.push(clock[clock.length - 1] + t);
    const fromPits = !(d.grid > 0) && !neverStarted(d.status, d.laptimes.length);
    // A car that broke down in the last tenth of the race is classified, but it was out (Norris, Austria 2024)
    const finished = d.laptimes.length > 0 && clock[clock.length - 1] > flag - 0.0005;
    const disqualified = d.status === "Disqualified" && finished;
    const early = !finished || !["Finished", "Lapped", "Disqualified"].includes(d.status);
    const waits = waitsOf(d);
    const all = d.stops.map((s, i) => ({
      lap: s.lap,
      red: underRed(s, i, waits),
      long: (s.dur ?? 0) > LONG_STOP_S,
      through: !!s.dur && (s.dur <= (led.get(s.lap) ?? -WITH_FIELD_S) + WITH_FIELD_S || (!d.stints.length && s.dur < usual - DROVE_THROUGH_S)),
      ...setsAt(d, s.lap, fresh),
    }));
    const visits = all.filter((v) => !v.red);
    const kept = (v: (typeof all)[number]) => v.through || sameSet(v.old, v.next);
    return {
      code: d.code,
      name: d.name,
      last: d.last,
      teamId: d.teamId,
      start: d.grid > 0 ? d.grid : behind + ++pits,
      fromPits,
      finish: d.pos,
      status: d.status,
      laps: d.laptimes.length,
      out: early,
      disqualified,
      places: [],
      gaps: [null],
      clock,
      stops: visits
        .filter((v) => v.long || !kept(v))
        .map((v) => ({ lap: v.lap, from: v.old?.[2] ?? null, to: kept(v) ? null : (v.next?.[2] ?? null) })),
      held: reds.flatMap((p) => heldOn(clock, p).map((lap) => ({ lap, pause: p }))),
      passes: visits.filter((v) => !v.long && kept(v)).map((v) => v.lap),
      noTyres: !d.stints.length,
      // The source's laps slip by one around a red flag, so a set of the same compound isn't surely another
      redTyres: all.some((v) => v.red && v.old && v.next && v.old[2] !== v.next[2]),
    };
  });
  // Places on the grid run from 1 with no holes, so a line never starts off the picture, and the pit lane is behind them
  [...cars].sort((a, b) => a.start - b.start).forEach((c, i) => {
    c.places[0] = i + 1;
    if (c.fromPits) c.start = i + 1;
  });
  // The first car away: the one on pole may never have started (Leclerc at Monaco in 2021)
  const away = cars.filter((c) => !neverStarted(c.status, c.laps)).reduce((a, b) => (b.places[0] < a.places[0] ? b : a), cars[0]);
  const leaders = [away.code];
  // From a lap whose time is an estimate on, a car's place is known but not its gap
  const guessed = new Map(replay.checks?.estimatedLaps?.map((e) => [e.code, e.lap]));
  for (let lap = 1; lap <= n; lap++) {
    // Two cars can share a time to the thousandth: the one that was ahead a lap before stays ahead
    const order = cars
      .filter((c) => c.laps >= lap)
      .sort((a, b) => Math.round((a.clock[lap] - b.clock[lap]) * 1000) || a.places[lap - 1] - b.places[lap - 1]);
    order.forEach((c, i) => {
      c.places[lap] = i + 1;
      c.gaps[lap] = stopped(lap) || lap >= (guessed.get(c.code) ?? Infinity) || c.held.some((h) => h.lap === lap) ? null : c.clock[lap] - order[0].clock[lap];
    });
    leaders.push(order[0]?.code ?? leaders[lap - 1]);
  }
  // The last lap's gap is the official one, so the winning margin never shows with two values
  const winner = drivers[0];
  for (const [i, d] of drivers.entries()) {
    if (d.laps === winner.laps && cars[i].laps >= n && d.raceTime != null && winner.raceTime != null) {
      cars[i].gaps[n] = d.raceTime - winner.raceTime;
    }
  }
  return { laps: n, cars, by: Object.fromEntries(cars.map((c) => [c.code, c])), leaders, pauses, led: [...led.keys()], stops: drivers.some((d) => d.stops.length > 0), control: replay.rc.length > 0, ends: false };
}

/** How far `a` is behind `b` at the end of a lap, in seconds (negative when ahead), or null when it can't be said. */
export function between(a: Car, b: Car, lap: number): number | null {
  const x = a.gaps[lap];
  const y = b.gaps[lap];
  return x == null || y == null ? null : x - y;
}

/** The place a car's line is drawn at: held at its last lap's place once it has stopped. */
export function placeAt(car: Car, lap: number): number {
  return car.places[Math.min(Math.max(0, lap), car.places.length - 1)];
}
