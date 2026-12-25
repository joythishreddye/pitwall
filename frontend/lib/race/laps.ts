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
}

export interface Car {
  code: string;
  name: string;
  last: string;
  teamId: string;
  /** Where it started, counted from 1: a car from the pit lane starts behind the grid */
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
  /** Laps it went through the pit lane and soon out on the same tyres: a penalty, a quick repair, or the whole field led that way */
  passes: number[];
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
  /** Nobody kept race control's messages: this lap, over ten minutes long for every car, shows the race was stopped */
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
  /** Its stops are known. Nobody's means the source has none, so no car is said to have stopped or not */
  stops: boolean;
  /** Only its start and finish are known, nothing between them (endsOnly) */
  ends: boolean;
}

/** A stop around a red flag longer than this was the stoppage itself */
const RED_STOP_S = 300;

/** Longer than any pass through a pit lane or change of tyres: a repair, a stop even on the tyres the car came in on */
const LONG_STOP_S = 60;

/**
 * A car's second visit in a stoppage, out and in again before the restart, took 54 to 69 seconds in 2026; a change of
 * tyres straight after the restart takes 40 at most.
 */
const SECOND_VISIT_S = 45;

/** How far down a car may be and still be told as waiting out the race's stoppage */
const LAPS_DOWN = 5;

/** With no race control to say so, a lap this long for every car was a stoppage: no safety car lap is */
const STOOD_STILL_S = 600;

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};

/**
 * The laps the race stood still on, from the lap times alone: 2018 to 2022 have no race control messages. The middle of
 * the field took over ten minutes, and so did every car that drove on (one laps down waits on an earlier lap of its
 * own). All seven red flags of 2024 to 2026 show like that, and nothing else does.
 */
function stoodStill(replay: Replay): Pause[] {
  const out: Pause[] = [];
  for (let lap = 1; lap <= replay.laps; lap++) {
    const on = replay.drivers.map((d) => d.laptimes).filter((t) => t.length >= lap);
    if (median(on.map((t) => t[lap - 1])) <= STOOD_STILL_S) continue;
    // A car whose race ended on this lap may have got round before the flag
    const after = on.filter((t) => t.length > lap);
    if (!(after.length ? after : on).every((t) => Math.max(...t.slice(Math.max(0, lap - 1 - LAPS_DOWN), lap + 1)) > STOOD_STILL_S)) continue;
    const stood = replay.drivers.flatMap((d) => d.stops.filter((s) => Math.abs(s.lap - lap) <= 1 && (s.dur ?? 0) > RED_STOP_S).map((s) => s.dur as number));
    out.push({ kind: "red", inferred: lap, from: Math.max(1, lap - 1), to: Math.min(lap + 1, replay.laps), minutes: stood.length ? Math.round(median(stood) / 60) : null });
  }
  return out;
}

function pausesOf(replay: Replay): Pause[] {
  if (!replay.rc.length) return stoodStill(replay);
  const out: Pause[] = [];
  const open: Partial<Record<Pause["kind"], Pause>> = {};
  const lapOf = (e: ReplayEvent) => Math.min(Math.max(e.lap ?? 1, 1), replay.laps);
  for (const e of replay.rc) {
    if (e.t < 0) continue; // a delayed start isn't a stoppage of the race (Belgium 2025)
    if (e.kind === "sc" || e.kind === "vsc" || e.kind === "red") {
      const lap = lapOf(e);
      if (e.kind === "red") {
        // The lap the field stood still on is the longest one around the flag; the restart comes the lap after
        const time = (n: number) => median(replay.drivers.map((d) => d.laptimes[n - 1]).filter((t) => t > 0));
        const near = [lap, lap + 1, lap + 2].filter((n) => n <= replay.laps);
        const long = near.reduce((a, b) => (time(b) > time(a) ? b : a), lap);
        const stood = replay.drivers.flatMap((d) =>
          d.stops.filter((s) => s.lap >= lap && s.lap <= long && (s.dur ?? 0) > RED_STOP_S).map((s) => s.dur as number),
        );
        out.push({
          kind: "red",
          from: lap,
          to: Math.min(long + 1, replay.laps),
          minutes: stood.length ? Math.round(median(stood) / 60) : null,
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

/** 0 when the file counts a new set of tyres from the lap of the stop itself, 1 when from the lap after. */
function tyresFrom(replay: Replay): 0 | 1 {
  const starts = (add: number) =>
    replay.drivers.reduce((t, d) => t + d.stops.filter((s) => d.stints.some((x) => x[0] === s.lap + add)).length, 0);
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

export function raceLaps(replay: Replay): RaceLaps {
  const n = replay.laps;
  const pauses = pausesOf(replay);
  const stopped = (lap: number) => pauses.some((p) => p.kind === "red" && lap >= p.from && lap <= p.to);
  // A red flag's own stops are the car's wait and, on the flag's laps, a second visit after it. One before the wait is a
  // stop like any other, and so is a quick one after it. A stoppage nobody logged has no laps of its own, only the wait
  const underRed = (s: Stop, i: number, all: Stop[]) =>
    pauses.some((p) => {
      if (p.kind !== "red") return false;
      const waits = (x: Stop) => (x.dur ?? 0) > RED_STOP_S && x.lap >= p.from - LAPS_DOWN && x.lap < p.to;
      if (waits(s)) return true;
      const during = !p.inferred && s.lap >= p.from && s.lap < p.to;
      return during && (s.dur ?? Infinity) > SECOND_VISIT_S && !all.slice(i).some(waits);
    });
  /** When the winner on the road finished: a car whose last lap ended before that never took the flag */
  const flag = Math.min(...replay.drivers.filter((d) => d.laptimes.length >= n).map((d) => d.laptimes.reduce((a, b) => a + b, 0)));
  const fresh = tyresFrom(replay);
  const drivers = [...replay.drivers].sort((a, b) => a.pos - b.pos);
  const behind = Math.max(0, ...drivers.map((d) => d.grid));
  let pits = 0;
  const cars: Car[] = drivers.map((d) => {
    const clock = [0];
    for (const t of d.laptimes) clock.push(clock[clock.length - 1] + t);
    const fromPits = !(d.grid > 0);
    // A car that broke down in the last tenth of the race is classified, but it was out (Norris, Austria 2024)
    const finished = d.laptimes.length > 0 && clock[clock.length - 1] > flag - 0.0005;
    const disqualified = d.status === "Disqualified" && finished;
    const early = !finished || !["Finished", "Lapped", "Disqualified"].includes(d.status);
    const all = d.stops.map((s, i) => ({
      lap: s.lap,
      red: underRed(s, i, d.stops),
      long: (s.dur ?? 0) > LONG_STOP_S,
      // The last one to end there: a set can be listed twice for one lap
      old: d.stints.findLast((x) => x[1] === s.lap - 1 + fresh),
      next: d.stints.find((x) => x[0] === s.lap + fresh),
    }));
    const visits = all.filter((v) => !v.red);
    return {
      code: d.code,
      name: d.name,
      last: d.last,
      teamId: d.teamId,
      start: fromPits ? behind + ++pits : d.grid,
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
        .filter((v) => v.long || !sameSet(v.old, v.next))
        .map((v) => ({ lap: v.lap, from: v.old?.[2] ?? null, to: sameSet(v.old, v.next) ? null : (v.next?.[2] ?? null) })),
      passes: visits.filter((v) => !v.long && sameSet(v.old, v.next)).map((v) => v.lap),
      // The source's laps slip by one around a red flag, so a set of the same compound isn't surely another
      redTyres: all.some((v) => v.red && v.old && v.next && v.old[2] !== v.next[2]),
    };
  });
  // Places on the grid run from 1 with no holes, so a line never starts off the picture
  [...cars].sort((a, b) => a.start - b.start).forEach((c, i) => (c.places[0] = i + 1));
  const leaders = [cars.find((c) => c.places[0] === 1)?.code ?? cars[0].code];
  for (let lap = 1; lap <= n; lap++) {
    // Two cars can share a time to the thousandth: the one that was ahead a lap before stays ahead
    const order = cars
      .filter((c) => c.laps >= lap)
      .sort((a, b) => Math.round((a.clock[lap] - b.clock[lap]) * 1000) || a.places[lap - 1] - b.places[lap - 1]);
    order.forEach((c, i) => {
      c.places[lap] = i + 1;
      c.gaps[lap] = stopped(lap) ? null : c.clock[lap] - order[0].clock[lap];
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
  return { laps: n, cars, by: Object.fromEntries(cars.map((c) => [c.code, c])), leaders, pauses, stops: drivers.some((d) => d.stops.length > 0), ends: false };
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
