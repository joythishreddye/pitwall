import { getCircuitMeta, circuitPaths } from "@/lib/constants/circuits";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import { contrastRatio, liftOn } from "@/lib/contrast";
import { formatRaceDate, raceDay } from "@/lib/format";
import { gridPlace, gridWords, ordinal } from "@/lib/home";
import type { Briefing } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";

/*
 * The homepage map (DESIGN.md, The homepage): the season's tracks on a light page under a night lens, ported from the
 * Dec 13 mockup Joythish picked over the build that came after it (Dec 22). Every number here is the mockup's own; a
 * change to one is a change to his pick. These are the map's plain parts: which state the year is in, the tracks from
 * the calendar, the laptop grid and the phone column, the scroll-to-lens mapping on phones, the words for each point
 * of the year and the question a track puts in the ask box. The component measures each outline and draws.
 */

/** One race on the map. `winner` is null for a race not yet run. */
export interface MapTrack {
  id: number;
  season: number;
  round: number;
  race: string;
  d: string;
  /** Degrees the map turns the outline before it tilts it (TURNS). */
  turn: number;
  day: string | null;
  /** `grid` is where the winner started: 1 is pole, 0 the pit lane, null when the API doesn't say. */
  winner: { surname: string; team: string; teamRef: string; grid: number | null } | null;
  /** The track's colour in the lens: its winner's team, or a neutral grey before the race. */
  color: string;
}

/** An outline's own box in its drawing's units (its centre and size), and the turn the map gives it. */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  turn?: number;
}

/** Where a track sits in the field: its centre in px, its turn in degrees, its scale, and half its patch of the map. */
export interface Cell {
  x: number;
  y: number;
  rot: number;
  s: number;
  halfW: number;
  halfH: number;
}

export interface MapLayout {
  cells: Cell[];
  /** The lens's radius in px. */
  r: number;
  /** The field's height in px (the phone column sets its own). */
  height: number;
  /** Where the map leaves the ask box's column free, down from the field's top; null when tracks run over it too. */
  clear: number | null;
}

/** What a laptop's map has to fit in, in px in the field. */
export interface MapRoom {
  width: number;
  height: number;
  /** Where the tracks start, under the top bar. */
  top: number;
  /** How much of the field's foot the headline and its line take. */
  words: number;
  /** Where the ask box's column starts, with a gap before it. */
  aside: number;
}

/** The three points of the year, from the briefing the homepage loads (`picture.kind`). */
export type MapState =
  | { kind: "off"; season: number }
  | { kind: "week"; season: number; circuit: string; raceStart: string; phase: Briefing["phase"]; stale: boolean }
  | { kind: "after"; raceId: number };

export const NEUTRAL_TRACK = "#8A909C";
/** The page's ground, and the night's inside the lens. */
export const CHALK = "#E6E8E8";
export const NIGHT = "#0D0F13";
/** From this width the map is the laptop's grid; under it, one column you scroll through. */
export const LAPTOP_MIN = 760;

/**
 * The contour lines round every track: how wide each stroke is, in px at the median scale 0.3, widest first. Each is
 * drawn as a line under a stroke of the ground's own colour, so only its two edges show.
 */
const CONTOURS = [44, 35, 26, 18, 10];
/** The track's own line at the same scale. */
const LINE = 2.2;

/** The contour strokes' widths and the line's, in screen px, for a map whose median track is drawn at `scale`. */
export function lineWeights(scale: number): { contours: number[]; line: number } {
  return { contours: CONTOURS.map((w) => (w * scale) / 0.3), line: (LINE * scale) / 0.3 };
}

/** How long after the map appears a round's line starts to draw, in ms. */
export function drawDelay(round: number): number {
  return round * 45;
}

/** A team's colour as words on the night: its own, or lifted just enough to read (Red Bull and Ferrari). */
export function lensColor(color: string): string {
  return liftOn(color, NIGHT);
}

/**
 * The parked race's line on the light page after it's been run: its winner's team colour, or the team's darker shade
 * when the colour would fade into the page (Mercedes' teal is 1.1:1 on it).
 */
export function wonColor(teamRef: string): string {
  const color = getTeamHexColor(teamRef);
  return contrastRatio(color, CHALK) >= 3 ? color : getTeamDarkHexColor(teamRef);
}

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

/** The mockup stands Madring upright; the site's outline of it lies on its side. */
const TURNS: Record<string, number> = { madring: -90 };

/** The calendar's races that have an outline, in round order. */
export function mapTracks(races: RaceCalendarItem[]): MapTrack[] {
  const tracks: MapTrack[] = [];
  for (const race of [...races].sort((a, b) => a.round - b.round)) {
    const key = getCircuitMeta(race.circuit.name)?.key;
    const path = key ? circuitPaths[key] : undefined;
    if (!key || !path) continue;
    const w = race.winner ?? null;
    tracks.push({
      id: race.id,
      season: race.season,
      round: race.round,
      race: race.name,
      d: path.d,
      turn: TURNS[key] ?? 0,
      day: raceDay(race),
      winner: w
        ? { surname: w.surname, team: w.constructor_name, teamRef: w.constructor_ref, grid: w.grid ?? null }
        : null,
      color: w ? getTeamHexColor(w.constructor_ref) : NEUTRAL_TRACK,
    });
  }
  return tracks;
}

/**
 * After a race the briefing's podium can arrive before the calendar names the winner (the calendar is cached and
 * refreshed apart): the race's track then takes its winner, or only his grid place, from the podium.
 */
export function withRaceWinner(
  tracks: MapTrack[],
  raceId: number,
  winner: { name: string; team: string; teamId: string; grid: number } | undefined,
): MapTrack[] {
  if (!winner) return tracks;
  return tracks.map((t) => {
    if (t.id !== raceId) return t;
    if (t.winner) return t.winner.grid == null ? { ...t, winner: { ...t.winner, grid: winner.grid } } : t;
    return {
      ...t,
      winner: {
        surname: winner.name.split(" ").slice(-1)[0] || winner.name,
        team: winner.team,
        teamRef: winner.teamId,
        grid: winner.grid,
      },
      color: getTeamHexColor(winner.teamId),
    };
  });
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

/**
 * The track the lens opens on with no race to park on: the middle of a season that has run (round 13 of 23), else the
 * last race run, so it never opens on a race nobody has won.
 */
export function startIndex(tracks: Pick<MapTrack, "winner">[]): number {
  if (!tracks.length) return 0;
  if (tracks.every((t) => t.winner)) return Math.min(tracks.length - 1, Math.ceil(tracks.length / 2));
  let last = tracks.length - 1;
  while (last > 0 && !tracks[last].winner) last--;
  return last;
}

/** A fixed pseudo-random number in [0, 1) for a seed, so the map's small turns and offsets are the same every visit. */
export function seeded(i: number): number {
  const x = Math.sin(i * 99.13) * 43758.5453;
  return x - Math.floor(x);
}

/** The scale that fits a box, turned by `rot` degrees, inside aw x ah. */
export function fitScale(box: Box, rot: number, aw: number, ah: number): number {
  const cos = Math.abs(Math.cos((rot * Math.PI) / 180));
  const sin = Math.abs(Math.sin((rot * Math.PI) / 180));
  const rw = box.w * cos + box.h * sin;
  const rh = box.w * sin + box.h * cos;
  if (rw <= 0 || rh <= 0) return 0;
  return Math.max(0, Math.min(aw / rw, ah / rh));
}

/** The lens's radius: 74% of a cell's smaller side, in px no less than holds the longest label and no more than this. */
const LENS_SHARE = 0.74;
const LENS_MIN = 84;
const LENS_MAX = 170;
/** How far the lens on a last-row track may reach into the headline's box, its ring aside: the capitals start lower. */
const LENS_DIP = 5;
/** How far off its cell's middle a track is set at most, as a share of the cell. */
const SET_OFF = 0.04;
/** How far apart the short last row may set its tracks, in cells of the rows over it. */
const LAST_SPREAD = 1.2;
/** The map leaves the ask box's column free if its tracks stay at least this big, as a share of their best size. */
const CLEAR_WORTH = 0.9;

/** The tallest rows that keep the lens off the headline when it's on a track in the last of them. */
function rowHeight(rows: number, cw: number, free: number): number {
  const room = free + LENS_DIP;
  // Down to the last row's tracks, then the lens's radius: a share of the row's height, or of a narrower cell's width
  const down = rows - 0.5 + SET_OFF;
  const square = room / (down + LENS_SHARE);
  if (square <= cw) return square;
  return Math.max(cw, Math.min((room - LENS_SHARE * cw) / down, free / rows));
}

/**
 * The laptop grid: of 6 to 10 columns, the count whose cells have the biggest side. The tracks sit in round order,
 * each fitted to 74% of its cell by its own outline, turned a little and set a little off its middle, so the grid
 * reads as a map but no two tracks touch. The rows run from under the top bar to over the headline, as tall as keeps
 * the lens off the headline. The short last row stops before the ask box's column, so an answer opening there covers
 * no track; in a window too narrow for that, it's centred over the whole width.
 */
export function laptopLayout(boxes: Box[], { width, height, top, words, aside }: MapRoom): MapLayout {
  const n = boxes.length;
  const free = Math.max(0, height - top - words);
  const grids = [6, 7, 8, 9, 10].map((cols) => {
    const rows = Math.ceil(n / cols);
    const cw = width / cols;
    const ch = rowHeight(rows, cw, free);
    const last = n - (rows - 1) * cols;
    // The last row's cells when it has to stop before the ask box's column
    const short = Math.min(cw * LAST_SPREAD, Math.max(0, aside) / last);
    return { cols, rows, cw, ch, last, short, side: Math.min(cw, ch), shortSide: Math.min(cw, ch, short) };
  });
  const best = grids.reduce((a, b) => (b.side > a.side ? b : a));
  // The best grid stops its last row short if that costs little, else the one that loses least by it
  const worth = (g: { shortSide: number }) => g.shortSide >= best.side * CLEAR_WORTH;
  const stops = worth(best) ? best : grids.reduce((a, b) => (b.shortSide > a.shortSide ? b : a));
  const clears = worth(stops);
  const { cols, rows, cw, ch, last, short } = clears ? stops : best;
  const lastW = clears ? short : cw;
  const lastX = ((clears ? aside : width) - last * lastW) / 2;
  const cells = boxes.map((box, i) => {
    const row = Math.floor(i / cols);
    const ends = row === rows - 1;
    const w = ends ? lastW : cw;
    const rot = Math.round((seeded(i + 3) - 0.5) * 16) + (box.turn ?? 0);
    return {
      x: (ends ? lastX : 0) + ((i % cols) + 0.5) * w + (seeded(i + 1) - 0.5) * 2 * SET_OFF * w,
      y: top + (row + 0.5) * ch + (seeded(i + 7) - 0.5) * 2 * SET_OFF * ch,
      rot,
      s: fitScale(box, rot, w * 0.74, ch * 0.74),
      // The set-off too, so two neighbours' patches always meet
      halfW: w * (0.5 + SET_OFF),
      halfH: ch * (0.5 + SET_OFF),
    };
  });
  const r = Math.round(Math.max(LENS_MIN, Math.min(LENS_MAX, Math.min(cw, ch) * LENS_SHARE)));
  return { cells, r, height, clear: clears ? top + (rows - 1) * ch : null };
}

/** The phone column: one track per row, zigzagging 10% either side of the centre, rows 60% of the width tall. */
export function phoneLayout(boxes: Box[], width: number): MapLayout {
  const ch = Math.round(width * 0.6);
  const top = Math.round(ch * 0.55);
  const bottom = Math.round(ch * 0.35);
  const cells = boxes.map((box, i) => {
    const rot = Math.round((seeded(i + 3) - 0.5) * 14) + (box.turn ?? 0);
    return {
      x: width * (0.5 + (i % 2 ? 0.1 : -0.1)),
      y: top + (i + 0.5) * ch,
      rot,
      s: fitScale(box, rot, width * 0.56, ch * 0.74),
      halfW: width,
      halfH: ch / 2,
    };
  });
  return { cells, r: Math.round(Math.min(width * 0.34, 150)), height: top + boxes.length * ch + bottom, clear: null };
}

/** The phone column's order: the parked race first, so it's on the first screen; the rest in round order. */
export function phoneOrder(count: number, parked: number | null): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  return parked == null ? all : [parked, ...all.filter((i) => i !== parked)];
}

/** The median scale, which the line weights are set against so every track's lines look the same. */
export function medianScale(cells: Pick<Cell, "s">[]): number {
  if (!cells.length) return 0.3;
  const s = cells.map((c) => c.s).sort((a, b) => a - b);
  return s[s.length >> 1];
}

/** What a phone's scroll is measured against: the field's top in the page, how far the page scrolls, the window. */
export interface ScrollRoom {
  fieldTop: number;
  maxScroll: number;
  viewport: number;
}

// The lens stays at 42% of the screen; `k` maps the whole scroll onto the whole column, so it reaches the last track
// as the page ends
function scrollScale(cells: Pick<Cell, "y">[], room: ScrollRoom): { y0: number; k: number } {
  const y0 = room.viewport * 0.42 - room.fieldTop;
  return { y0, k: Math.max(1, (cells[cells.length - 1].y - y0) / Math.max(1, room.maxScroll)) };
}

/**
 * Where the lens goes for a phone scroll: the tracks pass under it, its x gliding between the two nearest; once the
 * scroll rests (`resting`) it settles on the nearest track.
 */
export function scrollLens(
  cells: Pick<Cell, "x" | "y">[],
  args: ScrollRoom & { scrollY: number; resting: boolean },
): { x: number; y: number; index: number } {
  const first = cells[0];
  const last = cells[cells.length - 1];
  const { y0, k } = scrollScale(cells, args);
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

/**
 * The scroll that puts the lens on a track (a tap's and the keyboard's way down a phone's column): the one with the
 * track at 42% of the screen, clear of an open answer, or as near it as still leaves the lens on that track.
 */
export function scrollFor(cells: Pick<Cell, "x" | "y">[], index: number, room: ScrollRoom): number {
  const { y0, k } = scrollScale(cells, room);
  const { y } = cells[index];
  const past = index < cells.length - 1 ? (cells[index + 1].y - y) * 0.45 : 0;
  return Math.max(0, Math.min(room.maxScroll, y - y0, (y + past - y0) / k));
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

/** One line of the lens's label, in px: half its width, and where its letters start and end under the label's top. */
export interface LabelLine {
  half: number;
  top: number;
  bottom: number;
}

/** A track's label as the lens lays it out: its height and its lines. */
export interface LabelBox {
  tall: number;
  lines: LabelLine[];
}

/** The highest and lowest a label can start, from the lens's middle, with every line inside it; `off` is how far aside
    the label's middle is. No room at all gives low > high. */
function labelRoom({ lines }: LabelBox, r: number, off: number): { low: number; high: number } {
  let low = -Infinity;
  let high = Infinity;
  for (const { half, top, bottom } of lines) {
    const across = half + off;
    const reach = across < r ? Math.sqrt(r * r - across * across) : 0;
    low = Math.max(low, -reach - top);
    high = Math.min(high, reach - bottom);
  }
  return { low, high };
}

/**
 * Where the label starts, down from the lens's middle: over the track's lower part, as the mockup has it, and higher
 * when a line would run past the lens there (a long name in a small window, or a label kept off the window's side).
 */
export function labelTop(label: LabelBox, r: number, off = 0): number {
  const { low, high } = labelRoom(label, r, off);
  const top = Math.min(r * 0.36, r * 0.84 - label.tall, high);
  return low > high ? (low + high) / 2 : Math.max(low, top);
}

/**
 * How near the window's side the lens's middle can come with its label whole: the label stops `edge` px from the side
 * and moves up inside the lens as the lens goes on, until it has nowhere left to go.
 */
export function lensMargin(label: LabelBox, r: number, edge: number): number {
  const half = Math.max(0, ...label.lines.map((l) => l.half));
  let off = 0;
  for (let step = r / 2; step > 0.25; step /= 2) {
    const { low, high } = labelRoom(label, r, off + step);
    if (low <= high) off += step;
  }
  return Math.max(0, half + edge - off);
}

/**
 * Where the lens stops on its way to a point by the window's side: `margins[i]` is how near the side the label of the
 * track in cell i lets it come (lensMargin). Moving it in can bring another track nearest, whose label then counts.
 */
export function besideWindow(
  cells: Pick<Cell, "x" | "y">[],
  margins: number[],
  to: { x: number; y: number },
  width: number,
): number {
  let margin = 0;
  let x = to.x;
  for (;;) {
    const need = margins[nearestIndex(cells, x, to.y)];
    if (need <= margin) return x;
    margin = need;
    x = Math.max(margin, Math.min(to.x, width - margin));
  }
}

/**
 * Whether a point is on any track's patch of the map. The patches meet, so between two tracks it always is; past the
 * tracks it isn't, and there the lens names nothing and a click asks nothing.
 */
export function onTracks(cells: Pick<Cell, "x" | "y" | "halfW" | "halfH">[], x: number, y: number): boolean {
  return cells.some((c) => Math.abs(x - c.x) <= c.halfW && Math.abs(y - c.y) <= c.halfH);
}

/** The race's name in the lens: "United States GP", so it fits. */
export function shortRace(race: string): string {
  return race.replace(/\bGrand Prix\b/, "GP");
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A race's day in the lens: "Sun 6 Dec"; null for a day it can't read. */
export function dayLabel(day: string | null): string | null {
  const date = formatRaceDate(day);
  if (!day || date === "—") return null;
  return `${WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]} ${date.replace(/^0/, "")}`;
}

/** The lens's first line: "Round 14", with its day for the race the lens parks on. */
export function roundLine(track: Pick<MapTrack, "round" | "day">, parked: boolean): string {
  const day = parked ? dayLabel(track.day) : null;
  return day ? `Round ${track.round}, ${day}` : `Round ${track.round}`;
}

/** The lens's line under the race: "Antonelli, from 19th", or the race's day before it's run. */
export function trackLine(track: Pick<MapTrack, "winner" | "day">): string {
  const w = track.winner;
  if (!w) return dayLabel(track.day) ?? "Not run yet";
  if (w.grid == null) return `${w.surname}, ${w.team}`;
  return `${w.surname}, from ${w.grid > 1 ? ordinal(w.grid) : gridPlace(w.grid)}`;
}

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

/** The race's place after "in": "the Netherlands", "the United States". */
function inPlace(race: string): string {
  const place = placeOf(race);
  return place === "United States" ? `the ${place}` : place.replace(/^The /, "the ");
}

/**
 * The question a track puts in the ask box: how its race was won, from where its winner started; for a race still to
 * run, what to know before it; and for the one the lens parks on in race week (`next`), last year's.
 */
export function trackQuestion(track: Pick<MapTrack, "race" | "winner">, next = false): string {
  const w = track.winner;
  if (w) {
    const from = gridPlace(w.grid);
    return `How did ${w.surname} win the ${track.race}${from ? ` from ${from}` : ""}?`;
  }
  if (next) return `What happened in ${inPlace(track.race)} last year?`;
  return `What should I know before the ${track.race}?`;
}

/** What the ask box offers with no season in and no question from the briefing (an empty Ask doesn't send it). */
export const ASK_ANYTHING = "Ask anything about Formula 1";

/**
 * What the ask box offers before anyone types, and what an empty Ask sends: in race week and after a race, the parked
 * race's question; in the off-season, the briefing's first (how the title was won).
 */
export function askPlaceholder(state: MapState, parked: MapTrack | null, chips: string[]): string {
  if (state.kind !== "off" && parked) return trackQuestion(parked, state.kind === "week");
  return chips[0] ?? ASK_ANYTHING;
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

/** Where a race sits in its season: "the last race of 2026", "the first race of 2026" or "round 14 of 23". */
function raceInSeason(round: number, rounds: number, season: number): string {
  if (round >= rounds) return `the last race of ${season}`;
  if (round === 1) return `the first race of ${season}`;
  return `round ${round} of ${rounds}`;
}

const sentence = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}.`;

/** The words for a point of the year: the headline and the line under it (a phone's says scroll, not move over). */
export interface MapWords {
  headline: string;
  hint: string;
  phoneHint: string;
}

/** The headline and its line for each point of the year. `rounds` is how many races the season has. */
export function mapWords(args: {
  state: MapState;
  briefing: Pick<Briefing, "title" | "picture">;
  season: number;
  rounds: number;
  tracks: Pick<MapTrack, "id" | "winner">[];
  parked: MapTrack | null;
}): MapWords {
  const { state, briefing, season, rounds, tracks, parked } = args;
  const others = parked ? tracks.filter((t) => t.id !== parked.id) : tracks;
  const run = others.filter((t) => t.winner).length;

  if (state.kind === "off") {
    return {
      headline: `The ${season} season, track by track.`,
      hint: `Move over a track to see ${run ? "who won there" : "when it's raced"}. Tap one to ask about it.`,
      phoneHint: `Scroll through the season to see ${run ? "who won where" : "when each track is raced"}. Tap a track to ask about it.`,
    };
  }

  const where = parked ? raceInSeason(parked.round, rounds, season) : null;
  if (state.kind === "week") {
    const place = placeOf(parked?.race ?? briefing.title);
    const p = briefing.picture;
    const day = p.kind === "sessions" ? DAYS[p.raceStartText.slice(0, 3)] : undefined;
    const lead = where ? `${sentence(where)} ` : "";
    // "the other 22", "the first 13", and after round 1 just "the first"
    const count = run > 1 ? ` ${run}` : "";
    const rest = !run
      ? "to see the rest of the season."
      : `to see who won the ${run === others.length ? "other" : "first"}${count}.`;
    return {
      headline: state.stale
        ? `${place}: checking for the latest.`
        : state.phase === "under_way"
          ? `${place}: the race is on.`
          : state.phase === "results_soon"
            ? `${place}: the result is coming in.`
            : day
              ? `${place}, this ${day}.`
              : `${place}, this week.`,
      hint: `${lead}Move over the other tracks to see ${run ? "who won there" : "when they're raced"}.`,
      phoneHint: `${lead}Scroll on ${rest}`,
    };
  }

  const from = gridWords(parked?.winner?.grid ?? null);
  const lead = !where ? "" : from ? `From ${from}, in ${where}. ` : `${sentence(where)} `;
  const hint = `${lead}Tap any track to ask about it.`;
  return { headline: `${briefing.title}.`, hint, phoneHint: hint };
}

/** A headline with a letter that hangs under its line before its last word, so it can have capitals right under it. */
export function hasTails(headline: string): boolean {
  return /[gjpqy]/.test(headline.replace(/\S+$/, ""));
}

/** The latest question in a thread and its answer, if one has come (an answer that failed before it began has none). */
export function lastExchange<M extends { role: "user" | "assistant" }>(messages: M[]): { question: M | null; answer: M | null } {
  const last = messages[messages.length - 1];
  if (!last) return { question: null, answer: null };
  if (last.role === "user") return { question: last, answer: null };
  const before = messages[messages.length - 2];
  return { question: before?.role === "user" ? before : null, answer: last };
}
