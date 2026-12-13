import { getCircuitMeta, circuitPaths } from "@/lib/constants/circuits";
import { getTeamHexColor, teamColorAsText } from "@/lib/constants/teams";
import { formatRaceDate, raceDay } from "@/lib/format";
import type { Briefing } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";

/*
 * The homepage map (DESIGN.md, The homepage): the season's tracks on a light page under a night lens. These are its
 * plain parts: which state the year is in, the tracks from the calendar, the laptop grid and the phone column, the
 * scroll-to-lens mapping on phones and the questions a track puts in the ask box. The component measures each
 * outline once (getBBox) and does the drawing and the lens.
 */

/** One race on the map. `winner` is null for a race not yet run. */
export interface MapTrack {
  id: number;
  season: number;
  round: number;
  race: string;
  d: string;
  day: string | null;
  winner: { surname: string; team: string; teamRef: string } | null;
  /** The track's colour under the lens: the winner's team, or a neutral grey before the race. */
  color: string;
}

/** An outline's own box in its drawing's units (its centre and size). */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Where a track sits on screen: its centre, turn (degrees) and scale. */
export interface Cell {
  x: number;
  y: number;
  rot: number;
  s: number;
}

export interface MapLayout {
  cells: Cell[];
  /** The lens's radius in px. */
  r: number;
  /** The field's height in px (the phone column sets its own). */
  height: number;
}

/** The three points of the year, from the briefing the homepage loads (`picture.kind`). */
export type MapState =
  | { kind: "off"; season: number }
  | { kind: "week"; season: number; circuit: string; raceStart: string; phase: Briefing["phase"]; stale: boolean }
  | { kind: "after"; raceId: number };

export const NEUTRAL_TRACK = "#8A909C";
/** The night lens's ground. */
export const NIGHT = "#0D0F13";
/** Below this width the map is one column you scroll through. */
export const PHONE_MAX = 760;

/**
 * The point of the year from the briefing. `stale`: the briefing's validUntil has passed with no fresh one (a failed
 * ask), so a race said to be under way, or its result coming in, may no longer be: the page stops saying so.
 */
export function mapState(briefing: Pick<Briefing, "picture" | "phase">, stale = false): MapState {
  const p = briefing.picture;
  if (p.kind === "title_fight") return { kind: "off", season: p.season };
  if (p.kind === "podium") return { kind: "after", raceId: p.raceId };
  return {
    kind: "week",
    season: new Date(p.raceStart).getUTCFullYear(),
    circuit: p.circuit,
    raceStart: p.raceStart,
    phase: briefing.phase,
    stale: stale && (briefing.phase === "under_way" || briefing.phase === "results_soon"),
  };
}

/** The calendar's races that have an outline, in round order. */
export function mapTracks(races: RaceCalendarItem[]): MapTrack[] {
  const tracks: MapTrack[] = [];
  for (const race of [...races].sort((a, b) => a.round - b.round)) {
    const key = getCircuitMeta(race.circuit.name)?.key;
    const path = key ? circuitPaths[key] : undefined;
    if (!path) continue;
    const w = race.winner ?? null;
    tracks.push({
      id: race.id,
      season: race.season,
      round: race.round,
      race: race.name,
      d: path.d,
      day: raceDay(race),
      winner: w ? { surname: w.surname, team: w.constructor_name, teamRef: w.constructor_ref } : null,
      color: w ? getTeamHexColor(w.constructor_ref) : NEUTRAL_TRACK,
    });
  }
  return tracks;
}

/**
 * After a race the briefing's podium can arrive before the calendar names the winner (the calendar is cached and
 * refreshed apart): the race's track then takes its winner from the podium, so its question and colour are right.
 */
export function withRaceWinner(
  tracks: MapTrack[],
  raceId: number,
  winner: { name: string; team: string; teamId: string } | undefined,
): MapTrack[] {
  if (!winner) return tracks;
  return tracks.map((t) =>
    t.id === raceId && !t.winner
      ? {
          ...t,
          winner: { surname: winner.name.split(" ").slice(-1)[0] || winner.name, team: winner.team, teamRef: winner.teamId },
          color: getTeamHexColor(winner.teamId),
        }
      : t,
  );
}

/** The index of the track the lens parks on in race week and after a race; null in the off-season or unmatched. */
export function parkedIndex(tracks: MapTrack[], state: MapState): number | null {
  let i = -1;
  if (state.kind === "after") i = tracks.findIndex((t) => t.id === state.raceId);
  if (state.kind === "week") {
    const key = getCircuitMeta(state.circuit)?.key;
    i = key ? tracks.findIndex((t) => t.d === circuitPaths[key]?.d && t.winner == null) : -1;
    if (i < 0 && key) i = tracks.findIndex((t) => t.d === circuitPaths[key]?.d);
  }
  return i < 0 ? null : i;
}

/** A fixed pseudo-random number in [0, 1) for a seed, so the map's small turns and offsets are the same every visit. */
export function seeded(i: number): number {
  const x = Math.sin(i * 99.13) * 43758.5453;
  return x - Math.floor(x);
}

/** The scale that fits a box, turned by `rot` degrees, inside aw x ah. */
export function fitScale(box: Box, rot: number, aw: number, ah: number): number {
  const a = Math.abs((rot * Math.PI) / 180);
  const rw = box.w * Math.cos(a) + box.h * Math.sin(a);
  const rh = box.w * Math.sin(a) + box.h * Math.cos(a);
  if (rw <= 0 || rh <= 0) return 0;
  return Math.min(aw / rw, ah / rh);
}

/**
 * The laptop grid: the column count (6 to 10) that gives the biggest cells between `top` and `bottom`, each track
 * fitted to 74% of its cell by its own outline and turned a little, each row spaced evenly and the last row centred,
 * so no two touch and none sit far apart.
 */
export function laptopLayout(boxes: Box[], width: number, height: number, top: number, bottom: number): MapLayout {
  const n = boxes.length;
  const usable = Math.max(1, height - top - bottom);
  let best = { cols: 6, rows: Math.ceil(n / 6), size: -1 };
  for (let cols = 6; cols <= 10; cols++) {
    const rows = Math.ceil(n / cols);
    const size = Math.min(width / cols, usable / rows);
    if (size > best.size) best = { cols, rows, size };
  }
  const { cols, rows } = best;
  const cw = width / cols;
  const ch = usable / rows;
  // Each track fitted to 74% of its cell by its own outline and turned a little; then each row spaced evenly, the
  // same gap between every pair of neighbours (his Dec 13 ask: none touching, none far apart)
  const fitted = boxes.map((box, i) => {
    const rot = Math.round((seeded(i + 3) - 0.5) * 16);
    const s = fitScale(box, rot, cw * 0.74, ch * 0.74);
    const a = Math.abs((rot * Math.PI) / 180);
    return { rot, s, w: (box.w * Math.cos(a) + box.h * Math.sin(a)) * s };
  });
  const rowsOf = Array.from({ length: rows }, (_, r) => fitted.slice(r * cols, (r + 1) * cols));
  const sum = (row: typeof fitted) => row.reduce((t, f) => t + f.w, 0);
  // A full row: equal gaps, half a gap at each edge; the short last row takes the full rows' average gap, centred
  const fullGaps = rowsOf.slice(0, -1).map((row) => (width - sum(row)) / row.length);
  const cells: Cell[] = [];
  rowsOf.forEach((row, r) => {
    const last = r === rows - 1 && rows > 1;
    const fit = (width - sum(row)) / row.length;
    const gap = last ? Math.min(fit, fullGaps.reduce((t, g) => t + g, 0) / fullGaps.length) : fit;
    let x = (width - sum(row) - gap * (row.length - 1)) / 2;
    row.forEach((f, k) => {
      const i = r * cols + k;
      cells.push({ x: x + f.w / 2, y: top + (r + 0.5) * ch + (seeded(i + 7) - 0.5) * ch * 0.08, rot: f.rot, s: f.s });
      x += f.w + gap;
    });
  });
  return { cells, r: Math.round(Math.min(170, Math.min(cw, ch) * 0.74)), height };
}

/** The phone column: one track per row, zigzagging 10% either side of the centre, rows 60% of the width tall. */
export function phoneLayout(boxes: Box[], width: number): MapLayout {
  const ch = Math.round(width * 0.6);
  const top = Math.round(ch * 0.55);
  const bottom = Math.round(ch * 0.35);
  const cells = boxes.map((box, i) => {
    const rot = Math.round((seeded(i + 3) - 0.5) * 14);
    return {
      x: width * (0.5 + (i % 2 ? 0.1 : -0.1)),
      y: top + (i + 0.5) * ch,
      rot,
      s: fitScale(box, rot, width * 0.56, ch * 0.74),
    };
  });
  return { cells, r: Math.round(Math.min(width * 0.34, 150)), height: top + boxes.length * ch + bottom };
}

/** The phone column's order: the parked race first, so it's on the first screen; the rest in round order. */
export function phoneOrder(count: number, parked: number | null): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  return parked == null ? all : [parked, ...all.filter((i) => i !== parked)];
}

/** The median scale, which the line weights are set against so every track's rings look the same. */
export function medianScale(cells: Cell[]): number {
  if (!cells.length) return 0.3;
  const s = cells.map((c) => c.s).sort((a, b) => a - b);
  return s[s.length >> 1];
}

/**
 * Where the lens goes for a phone scroll. The lens stays at 42% of the screen and the tracks pass under it; the
 * whole scroll maps onto the whole column (k >= 1), so the lens reaches the last track as the page ends. Between two
 * tracks its x follows a smoothstep; once the scroll rests (`resting`) it settles on the nearest track.
 */
export function scrollLens(
  cells: Pick<Cell, "x" | "y">[],
  args: { fieldTop: number; scrollY: number; maxScroll: number; viewport: number; resting: boolean },
): { x: number; y: number; index: number } {
  const first = cells[0];
  const last = cells[cells.length - 1];
  const y0 = args.viewport * 0.42 - args.fieldTop;
  const k = Math.max(1, (last.y - y0) / Math.max(1, args.maxScroll));
  const y = Math.max(first.y, Math.min(last.y, y0 + args.scrollY * k));
  if (args.resting) {
    let n = 0;
    cells.forEach((c, i) => {
      if (Math.abs(c.y - y) < Math.abs(cells[n].y - y)) n = i;
    });
    return { x: cells[n].x, y: cells[n].y, index: n };
  }
  let i = 0;
  while (i < cells.length - 2 && cells[i + 1].y < y) i++;
  const a = cells[i];
  const b = cells[i + 1] ?? a;
  const u = b === a ? 0 : Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
  const e = u * u * (3 - 2 * u);
  return { x: a.x + (b.x - a.x) * e, y, index: u < 0.5 ? i : Math.min(i + 1, cells.length - 1) };
}

/** The track nearest a point. */
export function nearestIndex(cells: Pick<Cell, "x" | "y">[], x: number, y: number): number {
  let best = 0;
  let bd = Infinity;
  cells.forEach((c, i) => {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** The question "Ask the engineer" puts in the box for a track. */
export function trackQuestion(track: Pick<MapTrack, "season" | "race" | "winner">): string {
  const race = `the ${track.season} ${track.race}`;
  return track.winner ? `How did ${track.winner.surname} win ${race}?` : `What should I know before ${race}?`;
}

/** The colour a winner's name takes in the lens: his team's, unless that colour isn't readable as small text. */
export function winnerTextColor(teamRef: string): string {
  return teamColorAsText(teamRef, false) ? getTeamHexColor(teamRef) : "#FFFFFF";
}

/** The lens's small line for a track: "Antonelli, Mercedes", or the race's day before it's run. */
export function trackLine(track: Pick<MapTrack, "winner" | "day">): string {
  if (track.winner) return `${track.winner.surname}, ${track.winner.team}`;
  return track.day ? `Coming up, ${formatRaceDate(track.day)}` : "Coming up";
}

const DAYS: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

/** A race named after its country's adjective, and the place a headline names instead. */
const PLACES: Record<string, string> = {
  Australian: "Australia",
  Austrian: "Austria",
  Belgian: "Belgium",
  Brazilian: "Brazil",
  British: "Britain",
  Canadian: "Canada",
  Chinese: "China",
  Dutch: "The Netherlands",
  French: "France",
  German: "Germany",
  Hungarian: "Hungary",
  Italian: "Italy",
  Japanese: "Japan",
  Mexican: "Mexico",
  Portuguese: "Portugal",
  Russian: "Russia",
  "Saudi Arabian": "Saudi Arabia",
  Spanish: "Spain",
  Turkish: "Turkey",
};

/** "Abu Dhabi" from "Abu Dhabi Grand Prix", "Australia" from "Australian Grand Prix". */
export function placeOf(race: string): string {
  const name = race.replace(/\s+Grand Prix.*$/, "").trim() || race;
  return PLACES[name] ?? name;
}

/** The headline and the line under it, for each point of the year. */
export function mapWords(args: {
  state: MapState;
  briefing: Pick<Briefing, "title" | "eyebrow" | "picture">;
  season: number;
  parked: MapTrack | null;
  roundsInSeason: number;
}): { headline: string; line: string; phoneLine: string } {
  const { state, briefing, parked } = args;
  if (state.kind === "off") {
    return {
      headline: `The ${args.season} season, track by track.`,
      line: "Move over a track to see who won there. Click one to ask about it.",
      phoneLine: "Scroll through the season to see who won where. Tap a track to ask about it.",
    };
  }
  const last = parked != null && parked.round === args.roundsInSeason;
  const which = parked
    ? last
      ? `The last race of ${parked.season}.`
      : `Round ${parked.round} of ${args.roundsInSeason}.`
    : "";
  if (state.kind === "week") {
    const place = placeOf(parked?.race ?? briefing.title);
    const p = briefing.picture;
    const day = p.kind === "sessions" ? DAYS[p.raceStartText.slice(0, 3)] : undefined;
    const headline = state.stale
      ? `${place}: checking for the latest.`
      : state.phase === "under_way"
        ? `${place}: the race is on.`
        : state.phase === "results_soon"
          ? `${place}: the result is coming in.`
          : day
            ? `${place}, this ${day}.`
            : `${place}, this week.`;
    return {
      headline,
      line: `${which} Move over the other tracks to see who won there.`.trim(),
      phoneLine: `${which} Scroll on to see who won the others.`.trim(),
    };
  }
  // No winner's grid place (his Dec 13 answer 6): "The last race of 2026." / "Round 21 of 23."
  const line = which;
  return {
    headline: `${briefing.title}.`,
    line: `${line} Click any track to ask about it.`.trim(),
    phoneLine: `${line} Tap any track to ask about it.`.trim(),
  };
}
