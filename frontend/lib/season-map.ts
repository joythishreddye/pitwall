import { getCircuitMeta, circuitPaths } from "@/lib/constants/circuits";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import { contrastRatio } from "@/lib/contrast";
import { formatRaceDate, raceDay } from "@/lib/format";
import type { Briefing, BriefingLine } from "@/lib/schemas/briefing";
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
  /** What an answer may call the race (`raceNamer`): none shared with another track of the season. */
  names: string[];
}

/** An outline's own box in its drawing's units (its centre and size). */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

/** Where a track sits on screen: its centre, turn (degrees) and scale, and its turned outline's half width and height. */
export interface Cell {
  x: number;
  y: number;
  rot: number;
  s: number;
  hw: number;
  hh: number;
}

export interface MapLayout {
  cells: Cell[];
  /** The lens's radius in px. */
  r: number;
  /** The field's height in px (the phone column sets its own). */
  height: number;
  /**
   * On a laptop, each cell's track and label as one stack in the lens (`lensStack`): how far the lens's centre sits
   * below the cell's (negative: above it), where the label's top sits from the lens's centre, and how much its race's
   * name is scaled to fit (1: as set).
   */
  stacks?: { dy: number; top: number; fit: number }[];
}

/** The three points of the year, from the briefing the homepage loads (`picture.kind`). */
export type MapState =
  | { kind: "off"; season: number }
  | { kind: "week"; season: number; circuit: string; raceStart: string; phase: Briefing["phase"]; stale: boolean }
  | { kind: "after"; raceId: number };

export const NEUTRAL_TRACK = "#8A909C";
/**
 * The next race in race week, lit white in the lens (the craft pass, Dec 14: red is the page's action colour, and a
 * red track reads as a Ferrari win to a fan).
 */
export const NEXT_RACE = "#FFFFFF";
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

/** The calendar's races that have an outline, in round order, each with the names an answer may call it by. */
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
      day: raceDay(race),
      winner: w ? { surname: w.surname, team: w.constructor_name, teamRef: w.constructor_ref } : null,
      color: w ? getTeamHexColor(w.constructor_ref) : NEUTRAL_TRACK,
      names: raceNames(race, key),
    });
  }
  // A name two tracks share ("Spain" for Barcelona and Madrid, "United States" for Miami, Austin and Las Vegas)
  // points at neither
  const owners = new Map<string, number>();
  for (const t of tracks) for (const n of t.names) owners.set(n, (owners.get(n) ?? 0) + 1);
  return tracks.map((t) => ({ ...t, names: t.names.filter((n) => owners.get(n) === 1) }));
}

/**
 * The names a circuit goes by that the calendar's own text lacks, by its key in lib/constants/circuits.ts: the ones
 * fans and race reports use ("Interlagos", "COTA"), older spellings ("Losail") and a race's other name ("Mexican GP").
 */
const NICKNAMES: Record<string, string[]> = {
  albert_park: ["Albert Park"],
  americas: ["COTA"],
  bahrain: ["Sakhir"],
  catalunya: ["Catalunya", "Montmeló"],
  hungaroring: ["Hungaroring"],
  imola: ["Imola"],
  interlagos: ["Interlagos"],
  jeddah: ["Jeddah"],
  losail: ["Losail"],
  marina_bay: ["Marina Bay"],
  red_bull_ring: ["Red Bull Ring"],
  rodriguez: ["Hermanos Rodríguez", "Mexican Grand Prix", "Mexican GP"],
  sepang: ["Sepang"],
  spa: ["Spa-Francorchamps"],
  vegas: ["Vegas"],
  villeneuve: ["Gilles Villeneuve", "Montréal"],
  yas_marina: ["Yas Marina"],
};

/** A country the calendar gives as letters, by its name: "USA" in a sentence is as often "a USA-based team". */
const COUNTRY_NAMES: Record<string, string> = {
  USA: "United States",
  UK: "United Kingdom",
  UAE: "United Arab Emirates",
};

/**
 * Every name a race goes by, from the calendar's own text: the race ("Brazilian Grand Prix", "Brazilian GP"), its
 * place ("Abu Dhabi", or "Brazil" for an adjective, which on its own also describes drivers), its city, country and
 * circuit, the circuit's other names, a place with "Grand Prix" or "GP" ("São Paulo Grand Prix"), and each again
 * without its accents ("Sao Paulo").
 */
function raceNames(race: RaceCalendarItem, key: string): string[] {
  const stem = race.name.replace(/\s+Grand Prix.*$/, "").trim();
  const adjective = stem in PLACES;
  const names = new Set([race.name, shortRace(race.name), `${stem} Grand Prix`, `${stem} GP`, race.circuit.name]);
  const places = [adjective ? PLACES[stem] : stem, race.circuit.location, ...(NICKNAMES[key] ?? [])];
  for (const place of places) {
    if (!place) continue;
    names.add(place);
    if (!/Grand Prix|\bGP\b/.test(place)) {
      names.add(`${place} Grand Prix`);
      names.add(`${place} GP`);
    }
  }
  const country = race.circuit.country;
  if (country) names.add(COUNTRY_NAMES[country] ?? country);
  for (const name of [...names]) {
    const plain = name.normalize("NFD").replace(/\p{M}/gu, "");
    if (plain !== name) names.add(plain);
  }
  // A country's letters alone ("KSA") never count: in a sentence they're as often part of a word ("a UK-based team")
  return [...names].filter((n) => !/^[A-Z]{2,3}$/.test(n));
}

/** A run of an answer's text, and the track it names (null for plain text). */
export interface Segment {
  text: string;
  track: number | null;
}

/**
 * The answer's race names, matched to their tracks (indexes into `tracks`): whole words only ("Spain" isn't "Spa",
 * "Brazilian driver" isn't "Brazil"), case as written, the longest name first ("Mexico City Grand Prix", not "Mexico
 * City" and then plain text; "Red Bull Ring", while "Red Bull" names no race). The segments join back to the text.
 */
export function raceNamer(tracks: Pick<MapTrack, "names">[]): (text: string) => Segment[] {
  const owner = new Map<string, number>();
  tracks.forEach((t, i) => {
    for (const n of t.names) owner.set(n, i);
  });
  if (!owner.size) return (text) => (text ? [{ text, track: null }] : []);
  const alternatives = [...owner.keys()]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  return (text) => {
    const out: Segment[] = [];
    let at = 0;
    for (const m of text.matchAll(pattern)) {
      const track = owner.get(m[0].replace(/\s+/g, " "));
      if (track == null) continue;
      if (m.index > at) out.push({ text: text.slice(at, m.index), track: null });
      out.push({ text: m[0], track });
      at = m.index + m[0].length;
    }
    if (at < text.length) out.push({ text: text.slice(at), track: null });
    return out;
  };
}

/** The tracks an answer names, each once, in the order it first names them. */
export function namedTracks(segments: Segment[]): number[] {
  const seen: number[] = [];
  for (const s of segments) if (s.track != null && !seen.includes(s.track)) seen.push(s.track);
  return seen;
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

/** A box's width and height once turned by `rot` degrees. */
function turned(box: Box, rot: number): { w: number; h: number } {
  const a = Math.abs((rot * Math.PI) / 180);
  return { w: box.w * Math.cos(a) + box.h * Math.sin(a), h: box.w * Math.sin(a) + box.h * Math.cos(a) };
}

/**
 * How the lens holds its track on a laptop (the craft pass, round 2: the label's plate cut the lit track, and a clamped
 * lens lost its track at the rim). The night under it is magnified `magnify` times about its centre, `magnifyPhone` on a
 * phone: 1 on both since his Dec 18 pick (it was 1.3), a clear window rather than a magnifier, so the tracks round the
 * one under it stay where they are on the map (his Dec 18 words: the black circle seemed to cover the other circuits);
 * the track and its label are one stack centred in it, `gap` apart, the track's box kept `pad` and each line of the
 * label `air` inside its edge. Its rim is `rim` wide; it keeps `clear` px from the map's top and the words under the map, and `side` px from
 * the window's sides. The grid's columns start at least `gutter` px in, the words' band's padding (4% of the width
 * under 1000px). A race's name may shrink to `minFit` of its size so one long name doesn't make every lens bigger.
 */
export const LENS = { magnify: 1, magnifyPhone: 1, gap: 8, pad: 6, air: 5, rim: 5, clear: 24, side: 12, gutter: 40, minFit: 0.82 } as const;

/** Which of a label's lines is the race's name (after the round): the line that may shrink to fit. */
export const RACE_LINE = 1;

/** A label as measured on the page: its lines (from its top) and its height. */
export interface LabelSize {
  lines: LabelLine[];
  h: number;
}

/**
 * A track and its label as one stack in the lens, centred on it: the track (its turned box, `hh` half its height) over
 * the label (`under`), or under it, `gap` apart, both magnified `m` times about the lens's centre. `dy` is how far the
 * lens's centre sits below the track's centre (negative: above it); `top` is where the label's top sits from the lens's
 * centre.
 */
export function lensStack(
  hh: number,
  h: number,
  under: boolean,
  m: number = LENS.magnify,
  gap: number = LENS.gap,
): { dy: number; top: number } {
  const d = (gap + h) / (2 * m);
  return under ? { dy: d, top: m * hh + (gap - h) / 2 } : { dy: -d, top: -m * hh - (gap + h) / 2 };
}

/** A line's reach either side of the label's middle once its text is scaled by `fit` (the 3px of air round it stays). */
function fitted(half: number, fit: number): number {
  return fit === 1 ? half : 3 + (half - 3) * fit;
}

/**
 * The radius that holds a stack: the track's magnified box `pad` inside the edge, and each label line's ends `air`
 * inside it, the race's name scaled by `fit`.
 */
export function stackRadius(hw: number, hh: number, label: LabelSize, under: boolean, fit = 1): number {
  const m = LENS.magnify;
  const { dy, top } = lensStack(hh, label.h, under);
  let r = Math.hypot(m * hw, m * (Math.abs(dy) + hh)) + LENS.pad;
  label.lines.forEach((l, i) => {
    const far = Math.max(Math.abs(top + l.top), Math.abs(top + l.bottom));
    r = Math.max(r, Math.hypot(i === RACE_LINE ? fitted(l.half, fit) : l.half, far) + LENS.air);
  });
  return r;
}

/** How low a lens's centre may sit at `x`, keeping `clear` px from each obstacle under it, measured round the circle. */
export function floorAt(x: number, clear: number, below: Obstacle[]): number {
  let floor = Infinity;
  for (const o of below) {
    const gx = x < o.left ? o.left - x : x > o.right ? x - o.right : 0;
    if (gx < clear) floor = Math.min(floor, o.top - Math.sqrt(clear * clear - gx * gx));
  }
  return floor;
}

/** What the laptop grid sizes its lens from: each track's label (in the layout's order) and what sits under the map. */
export interface LensFit {
  labels: LabelSize[];
  below: Obstacle[];
}

// The rows never come closer than this, whatever the window (the tracks shrink with them)
const MIN_PITCH = 48;

/**
 * The most of its cell a laptop track may take: its column's width (so neighbours keep a quarter of a column between
 * them, and the mouse a plain pointer there), and the row pitch (which keeps the rows their air: his Dec 13 look asked
 * for more room between rows, not a smaller lens).
 */
export const TRACK_ROOM = { w: 0.74, h: 0.6 } as const;

/**
 * The laptop grid (the craft pass, round 5, after critic 4's S4: a justified sheet whose columns zigzagged, each track
 * fitted to its cell so a flat one came out twice a tall thin one's size). The tracks sit on fixed columns in round
 * order, each centred in its column, and the short last row sits centred under the full ones. Each is turned a little
 * and sized to one visual size: the same diagonal for every track, as big as the median track's room allows (half the
 * tracks reach it), and a track whose room can't hold that (`TRACK_ROOM`) as big as its room is. The columns start at
 * least the band's 40px in (`LENS.gutter`; 4% of the width under 1000px). The lens holds each track and its label as
 * one stack (`lensStack`): the label under the track, or over it on the last row, so the label never sits on the
 * track it names. Its one radius holds every track's stack (`stackRadius`), a long race name shrinking a little first
 * (`fit`, never under `LENS.minFit`). The rows are placed so no lens on its track is pushed off it: the first row's lens keeps its air from
 * the top, the last row's from the words under the map (`fit.below`, and a floor `bottom` px from the field's foot); and
 * the margins grow until a lens slid in from the window's side still holds its whole track. The radius depends on the
 * tracks' size and the room on the radius, so they're settled together. Of 6 to 10 columns, each cut to the fewest that
 * hold the tracks in as many rows (so the last row is never short), the one with the biggest tracks wins. No room is
 * kept for an answer: it opens in the headline's place (the craft pass, Dec 14).
 */
export function laptopLayout(
  boxes: Box[],
  width: number,
  height: number,
  top: number,
  bottom: number,
  fit?: LensFit,
): MapLayout {
  const n = boxes.length;
  const m = LENS.magnify;
  const base = Math.min(LENS.gutter, width * 0.04);
  const below: Obstacle[] = [...(fit?.below ?? []), { left: -Infinity, right: Infinity, top: height - bottom }];
  const labelOf = (k: number): LabelSize => fit?.labels[k] ?? { lines: [], h: 0 };
  // The lens is never taller than half the room between the map's top and the highest thing under it
  const room = Math.min(width, ...below.map((o) => o.top));
  const most = Math.max(24, Math.min(190, room / 2 - LENS.rim - LENS.clear));
  // For each count of rows, the fewest columns that hold every track, so the last row is short by less than one a
  // row (23 tracks: 8, 8 and 7, or 6, 6, 6 and 5; 10, 10 and 3 left a hole over the ask box at his 1910x950)
  const columns = new Set<number>();
  for (let c = 6; c <= 10; c++) columns.add(Math.max(1, Math.ceil(n / Math.max(1, Math.ceil(n / c)))));
  // Each track's small turn, its turned box (at its outline's own size) and that box's diagonal
  const outlines = boxes.map((box, i) => {
    const rot = Math.round((seeded(i + 3) - 0.5) * 16);
    const t = turned(box, rot);
    return { box, rot, t, diagonal: Math.hypot(t.w, t.h) };
  });
  let best: { layout: MapLayout; score: number } | null = null;
  for (const cols of columns) {
    const rows = Math.ceil(n / cols);
    let g = base;
    let pitch = Math.max(MIN_PITCH, (height - top - bottom) / rows);
    let y0 = top + pitch / 2;
    // Below 1 only when the lens meets its cap before it holds the biggest stack (big screens): the tracks shrink
    // until it does, so a capped lens never loses its track at the rim (round 2's review)
    let shrink = 1;
    let out: MapLayout | null = null;
    // The lens's radius so far: once the steps are damped it only grows, so a radius on the edge of a whole px can't
    // swing the rows a px back and forth until the steps run out (the stand-in tracks at 1910x950, at 1.3x)
    let held = 0;
    for (let step = 0; step < 24; step++) {
      const span = Math.max(1, width - 2 * g);
      const cw = span / cols;
      // The most each track may be in its cell, and the one diagonal every track takes: the median track's most, so
      // half the tracks reach it and the rest are as big as their room lets them be
      const fits = outlines.map(({ box, rot }) => fitScale(box, rot, cw * TRACK_ROOM.w * shrink, pitch * TRACK_ROOM.h * shrink));
      const reachable = outlines.map((o, i) => fits[i] * o.diagonal).sort((a, b) => a - b);
      const size = reachable[(n - 1) >> 1] ?? 0;
      const sized = outlines.map(({ rot, t, diagonal }, i) => {
        const s = Math.min(fits[i], diagonal > 0 ? size / diagonal : 0);
        return { rot, s, w: t.w * s, h: t.h * s };
      });
      const rowsOf = Array.from({ length: rows }, (_, r) => sized.slice(r * cols, (r + 1) * cols));
      const cells: Cell[] = [];
      const rowOf: number[] = [];
      rowsOf.forEach((row, r) => {
        // Each track centred in its column; a short row centred under the full ones (round 2 lined it up with the
        // headline's left edge, which left the page with round 5's centred band)
        const off = ((cols - row.length) * cw) / 2;
        row.forEach((f, j) => {
          cells.push({ x: g + off + cw * (j + 0.5), y: y0 + r * pitch, rot: f.rot, s: f.s, hw: f.w / 2, hh: f.h / 2 });
          rowOf.push(r);
        });
      });
      // The label under its track, but over it on the last row (it sits nearest the words under the map)
      const under = rowOf.map((r) => rows === 1 || r < rows - 1);
      const stacked = cells.map((c, k) => lensStack(c.hh, labelOf(k).h, under[k]));
      // One radius: every stack held with its race's name at the smallest it may be, then each name as big as it fits
      let need = 0;
      cells.forEach((c, k) => {
        need = Math.max(need, stackRadius(c.hw, c.hh, labelOf(k), under[k], LENS.minFit));
      });
      const r = Math.min(Math.max(step >= 4 ? held : 0, Math.ceil(need)), most);
      held = r;
      const stacks = stacked.map(({ dy, top: t }, k) => {
        const line = labelOf(k).lines[RACE_LINE];
        if (!line || line.half <= 3) return { dy, top: t, fit: 1 };
        const far = Math.max(Math.abs(t + line.top), Math.abs(t + line.bottom));
        const room = Math.sqrt(Math.max(0, (r - LENS.air) ** 2 - far * far));
        return { dy, top: t, fit: Math.max(LENS.minFit, Math.min(1, (room - 3) / (line.half - 3))) };
      });
      out = { cells, r, height, stacks };
      // Where the rows go so no lens on its track is pushed: the first row's lens off the top, the last row's off the
      // words (its centre where lensPlace would draw it, kept off the window's sides)
      const clear = r + LENS.rim + LENS.clear;
      const side = r + LENS.rim + LENS.side;
      let first = top;
      let last = Infinity;
      // And how far in the columns must start so a lens slid in from the side still holds a row's first and last
      // tracks: the most a track's far edge may sit off the lens's centre, at its height in the stack, less how far the
      // track already sits in from the margin (centred in its column, or in a short row's)
      let margin = base;
      const reach = (k: number) =>
        Math.sqrt(Math.max(0, (r - LENS.pad) ** 2 - (m * (cells[k].hh + Math.abs(stacks[k].dy))) ** 2)) / m;
      cells.forEach((c, k) => {
        if (rowOf[k] === 0) first = Math.max(first, clear - stacks[k].dy, top + c.hh);
        if (rowOf[k] === rows - 1) {
          const x = Math.min(Math.max(c.x, side), Math.max(side, width - side));
          last = Math.min(last, floorAt(x, clear, below) - stacks[k].dy);
        }
        // Each judged by where it ends (after a race the last track, the parked one, has the podium's tall label, so
        // the least reach)
        if (k === 0 || rowOf[k - 1] !== rowOf[k]) margin = Math.max(margin, side - reach(k) - Math.max(0, c.x - c.hw - g));
        if (k === n - 1 || rowOf[k + 1] !== rowOf[k])
          margin = Math.max(margin, side - reach(k) - Math.max(0, width - g - (c.x + c.hw)));
      });
      // Each aimed half a px inside its limit, so the layout it settles on (within a tenth of a px a row) keeps them all
      const y0Next = rows > 1 ? first + 0.5 : Math.min(first + 0.5, last - 0.5);
      const nextPitch = rows > 1 ? Math.max(MIN_PITCH, (last - 0.5 - y0Next) / (rows - 1)) : pitch;
      const nextG = Math.min(margin + 0.5, width / 4);
      // The tracks' share, aimed so the biggest stack needs half a px under the cap (the label's part doesn't shrink,
      // so it takes a few steps); back to whole once the cap no longer binds
      const nextShrink =
        need > most - 0.5 || shrink < 1
          ? Math.min(1, Math.max(0.25, (shrink * (most - 0.5 - LENS.pad)) / Math.max(1, need - LENS.pad)))
          : 1;
      if (!Number.isFinite(nextPitch) || !Number.isFinite(y0Next)) break;
      if (
        Math.abs(nextPitch - pitch) < 0.1 &&
        Math.abs(y0Next - y0) < 0.1 &&
        Math.abs(nextG - g) < 0.1 &&
        Math.abs(nextShrink - shrink) < 1e-3 &&
        need <= most
      )
        break;
      // Damped after a few steps, so a radius set by the tracks can't swing the rows back and forth
      const k = step < 4 ? 1 : 0.5;
      pitch += (nextPitch - pitch) * k;
      g += (nextG - g) * k;
      shrink += (nextShrink - shrink) * k;
      y0 = y0Next;
    }
    if (!out) continue;
    const score = medianScale(out.cells);
    if (!best || score > best.score + 1e-9) best = { layout: out, score };
  }
  return best?.layout ?? { cells: [], r: 0, height, stacks: [] };
}

/** The box around every track, with a margin: the lens follows the mouse only inside it. */
export function trackArea(cells: Cell[], margin: number): { left: number; top: number; right: number; bottom: number } {
  return {
    left: Math.min(...cells.map((c) => c.x - c.hw)) - margin,
    top: Math.min(...cells.map((c) => c.y - c.hh)) - margin,
    right: Math.max(...cells.map((c) => c.x + c.hw)) + margin,
    bottom: Math.max(...cells.map((c) => c.y + c.hh)) + margin,
  };
}

/** The track whose own box (with a margin) is under a point, the nearest if two are; null over the space between. */
export function trackAt(cells: Cell[], x: number, y: number, margin: number): number | null {
  let best: number | null = null;
  let bd = Infinity;
  cells.forEach((c, i) => {
    if (Math.abs(x - c.x) > c.hw + margin || Math.abs(y - c.y) > c.hh + margin) return;
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

/** The phone column: one track per row, zigzagging 10% either side of the centre, rows 60% of the width tall. */
export function phoneLayout(boxes: Box[], width: number): MapLayout {
  const ch = Math.round(width * 0.6);
  const top = Math.round(ch * 0.55);
  const bottom = Math.round(ch * 0.35);
  const cells = boxes.map((box, i) => {
    const rot = Math.round((seeded(i + 3) - 0.5) * 14);
    const s = fitScale(box, rot, width * 0.56, ch * 0.74);
    const t = turned(box, rot);
    return { x: width * (0.5 + (i % 2 ? 0.1 : -0.1)), y: top + (i + 0.5) * ch, rot, s, hw: (t.w * s) / 2, hh: (t.h * s) / 2 };
  });
  return { cells, r: Math.round(Math.min(width * 0.34, 150)), height: top + boxes.length * ch + bottom };
}

/** The phone column's order: the parked race first, so it's on the first screen; the rest in round order. */
export function phoneOrder(count: number, parked: number | null): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  return parked == null ? all : [parked, ...all.filter((i) => i !== parked)];
}

/** The median scale, which the line weights are set against so every track's rings look the same. */
export function medianScale(cells: Pick<Cell, "s">[]): number {
  if (!cells.length) return 0.3;
  const s = cells.map((c) => c.s).sort((a, b) => a - b);
  return s[s.length >> 1];
}

/** A contour ring round a track: its stroke's width in screen px, and how strong its line is (0 to 1). */
export interface Ring {
  w: number;
  ink: number;
}

/**
 * The contour rings' widths at the median scale 0.3, widest first (the mockup's contour lines); the least space
 * between two rings' lines, on average, that keeps all four (screen px); and the outermost ring's strength.
 */
export const RINGS = { widths: [40, 29, 19, 10], gap: 3, faintest: 0.4 } as const;

/**
 * The contour rings round every track at the median scale `scale`, widest first, fading evenly from RINGS.faintest at
 * the outside to full strength by the line, so the field reads as one surface (the craft pass, round 5, after critic
 * 4: five full-strength rings made each track a badge and turned small tracks into fuzz). Four, or three, the widest
 * left out, where four would sit under RINGS.gap px apart: at the median scale 0.18. With the clear lens (Dec 18) the
 * 2026 calendar's median scale is 0.20 at 1440x900 (rings 3.4px apart) and 0.16 at 1280x800 (2.7px) in the laptop
 * layout's test, so neither a state nor its words arriving flips the count; the cut was 2.8px (0.168) with the 1.3x
 * lens, when the tracks were smaller, and it would sit 4% from 1280x800's now. 1100x800 and 1536x864 (0.175, 0.176) keep
 * three rings, as they had with the 1.3x lens. Phones (0.31 and up at 320px) always have four.
 */
export function contourRings(scale: number): Ring[] {
  const { widths, gap, faintest } = RINGS;
  const width = (w: number) => (w * scale) / 0.3;
  // Each ring's line sits half its width out from the track's line
  const apart = (width(widths[0]) - width(widths[widths.length - 1])) / 2 / (widths.length - 1);
  const kept: readonly number[] = apart >= gap ? widths : widths.slice(1);
  return kept.map((w, i) => ({
    w: width(w),
    ink: Math.round((faintest + ((1 - faintest) * i) / (kept.length - 1)) * 100) / 100,
  }));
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

/**
 * The question a click (or a tap, or Enter in the keyboard's list) on a track puts in the ask box, its race named as
 * the lens names it ("the 2026 Abu Dhabi GP"), so it fits the field's line on a laptop (critic 5's #16: "Grand / Prix?"
 * wrapped with the last word alone). The year stays: it tells the engineer which running it means.
 */
export function trackQuestion(track: Pick<MapTrack, "season" | "race" | "winner">): string {
  const race = `the ${track.season} ${shortRace(track.race)}`;
  return track.winner ? `How did ${track.winner.surname} win ${race}?` : `What should I know before ${race}?`;
}

// A track's question as trackQuestion writes it, up to the race's "GP"
const TRACK_QUESTION = /^(How did .+ win|What should I know before) the \d{4} (.+?) GP\b/;

/**
 * A track's question in short, for a phone's field: "the 2026 Abu Dhabi GP" as "the Abu Dhabi GP" (critic 4, L5:
 * race week's took three lines at 360px, the third cut by the clamp's ellipsis). Anything else as it is. Only shown:
 * an empty Ask sends the whole question, whose year tells the engineer which running it means (a race named without
 * one is its latest).
 */
export function shortQuestion(text: string): string {
  return text.replace(TRACK_QUESTION, "$1 the $2 GP");
}

/** A race's day on the homepage: "6 Dec", with no leading zero (beside "29 Nov", "06 Dec" read as a slip). */
export function shortDate(day: string): string {
  return formatRaceDate(day).replace(/^0/, "");
}

/** The race's name in the lens: "United States GP", so it fits. */
export function shortRace(race: string): string {
  return race.replace(/\bGrand Prix\b/, "GP");
}

/**
 * Where the label's top sits for a lens at `y` of radius `r`: just under the centre (the mockup's rule), or mirrored
 * above it when it would pass `limit` (a phone's sticky ask box) or when the lens was slid up off its track (`flip`,
 * from `lensPlace`), so the label doesn't sit on the track. Inside the lens either way.
 */
export function labelTop(y: number, r: number, h: number, limit: number, flip = false): number {
  const dy = Math.min(r * 0.36, r * 0.84 - h);
  return flip || y + dy + h > limit ? y - dy - h : y + dy;
}

/** One line of the lens's label, from the label's top: `half` is how far its text reaches either side of the middle. */
export interface LabelLine {
  half: number;
  top: number;
  bottom: number;
}

/**
 * The smallest lens radius, from `base` up to `max`, whose label fits inside it: every line's ends within the
 * circle at the label's place (`labelTop`'s offset, under the centre or, `above`, mirrored over it). Lines are
 * measured from the label's top; `half` is half a line's text width. A label that can't fit even at `max` gets `max`.
 */
export function labelRadius(lines: LabelLine[], h: number, base: number, max: number, above = false): number {
  const fits = (r: number) => {
    const dy = Math.min(r * 0.36, r * 0.84 - h);
    // Mirrored, the label's top sits at -(dy + h) from the centre
    const start = above ? -dy - h : dy;
    return lines.every((l) => {
      const far = Math.max(Math.abs(start + l.top), Math.abs(start + l.bottom));
      return l.half * l.half + far * far <= r * r;
    });
  };
  for (let r = Math.ceil(base); r < max; r++) if (fits(r)) return r === Math.ceil(base) ? base : r;
  return max;
}

/**
 * One lens for a window and a point of the year (the craft pass, Dec 14: it was a different size on almost every
 * track): the smallest radius, from `base` (the grid's), that fits every label it may show, under its centre or
 * mirrored over it, and never past `most` (the room the map leaves it). The room wins over the grid's size.
 */
export function lensRadius(labels: { lines: LabelLine[]; h: number }[], base: number, most: number): number {
  // Measured before the page has settled, a value can come back as no number: the grid's own size stands in for it
  if (!Number.isFinite(most)) return Math.max(1, base);
  let r = base;
  for (const { lines, h } of labels) {
    r = Math.max(r, labelRadius(lines, h, base, most), labelRadius(lines, h, base, most, true));
  }
  r = Math.max(1, Math.min(r, most));
  return Number.isFinite(r) ? r : Math.max(1, base);
}

/** Something under the map that the lens keeps clear of, in the map's px: the headline, the answer, the ask box. */
export interface Obstacle {
  left: number;
  right: number;
  top: number;
}

/**
 * Where the lens is drawn: on its track (`at`), slid in so its edge (radius and rim, plus air: `clear` from its
 * centre) keeps off the map's top and each obstacle below it, measured round the circle (one off to the side lets it
 * sit lower), and `side` from the window's sides. The top wins when both can't hold. A lens slid up off its track (by
 * more than 15% of its radius `r`) turns a phone's label over its centre (`flip`), so it doesn't sit on the track.
 */
export function lensPlace(
  at: { x: number; y: number },
  clear: number,
  r: number,
  width: number,
  below: Obstacle[],
  side: number = clear,
): { x: number; y: number; flip: boolean } {
  const x = Math.min(Math.max(at.x, side), Math.max(side, width - side));
  const y = Math.max(clear, Math.min(at.y, floorAt(x, clear, below)));
  return { x, y, flip: at.y - y > r * 0.15 };
}

/**
 * One step of a critically damped spring pulling `x` (moving at `v` a second) toward `to`: `w` is its stiffness (per
 * second), `dt` the step in seconds. It starts gently and lands without overshoot, like a weighted lens, and it's exact
 * for any step, so a slow frame never throws the lens past its track.
 */
export function springStep(x: number, v: number, to: number, w: number, dt: number): [number, number] {
  const d = x - to;
  const c = v + w * d;
  const e = Math.exp(-w * dt);
  return [to + (d + c * dt) * e, (v - w * c * dt) * e];
}

/*
 * The homepage's entrance (DESIGN.md, Motion), in ms after the map appears; none of it under reduced motion. The
 * night comes first (the craft pass, round 4, B1: the lens opened at 3.4s at the edge of the eye):
 *    150  the lens opens on its race (`open`; the parked race, else the last race run, a phone's first track): it grows
 *         from its middle, rim and all, and the label comes up as it lands; then the ask box's radio chip keys up once
 *      0  the lines draw (`draw` each), outward from the lens's track (`outward`), one every `stagger`: a 23-race
 *         season is drawn by 1350, as the line starts (critic 3: "draw outward around it in under a second")
 *   +450  `ringLead` after a track's line starts, its rings ripple out from it, innermost first, `ringGap` apart
 *         (`ring` each), and as the widest comes in a ping runs past it and fades (`ping`): a radio call, the brand's
 *         mark (the craft pass, Dec 14: the first frame was 23 grey ring blobs with no lines, read as a skeleton)
 *   1400  the engineer's line types in, `cps` characters a second, and as it goes the races its driver won light one
 *         by one in round order (none before its own line has drawn)
 *   +rest after the line ends the off-season's tour takes its first step (`tourAt`). Pointing moves the lens at once
 */
export const ENTRANCE = {
  stagger: 25,
  draw: 800,
  ringLead: 450,
  ringGap: 50,
  ring: 260,
  ping: 640,
  typeAt: 1400,
  cps: 45,
  open: 150,
  rest: 1500,
} as const;

/** When the k-th track (in the map's order) starts to draw. */
export function lineAt(k: number): number {
  return k * ENTRANCE.stagger;
}

/** When the k-th track's ring j (0 the innermost) starts to come in. */
export function ringAt(k: number, j: number): number {
  return lineAt(k) + ENTRANCE.ringLead + j * ENTRANCE.ringGap;
}

/** When the k-th track's ping leaves: as the widest of its `rings` comes in. */
export function pingAt(k: number, rings: number): number {
  return ringAt(k, Math.max(0, rings - 1));
}

/** How many of the engineer's line's `chars` have typed in `since` ms after the map appeared. */
export function typedAt(since: number, chars: number): number {
  return Math.min(chars, Math.max(0, Math.floor(((since - ENTRANCE.typeAt) * ENTRANCE.cps) / 1000)));
}

/** When the engineer's line of `chars` characters has typed in whole. */
export function lineEndAt(chars: number): number {
  return ENTRANCE.typeAt + Math.ceil((chars * 1000) / ENTRANCE.cps);
}

/** When the off-season's tour takes its first step: `rest` after the engineer's line of `chars` characters ends. */
export function tourAt(chars: number): number {
  return lineEndAt(chars) + ENTRANCE.rest;
}

/**
 * The cell (in the map's order) the lens opens on at the entrance: the parked race's (race week, after a race), else
 * on a phone the first, where the scroll starts, else the last race run, where the season ended.
 */
export function startCell(order: number[], tracks: Pick<MapTrack, "winner">[], parked: number | null, phone: boolean): number {
  const at = (track: number) => order.indexOf(track);
  if (parked != null) return Math.max(0, at(parked));
  if (phone) return 0;
  let last = tracks.length - 1;
  while (last > 0 && !tracks[last].winner) last--;
  const k = at(last);
  return k < 0 ? Math.max(0, order.length - 1) : k;
}

/**
 * Each cell's place in the entrance's drawing (what `lineAt` and `ringAt` count): outward from the lens's cell, the
 * nearest first, ties in the map's order.
 */
export function outward(cells: { x: number; y: number }[], from: number): number[] {
  const o = cells[from];
  if (!o) return cells.map((_, k) => k);
  const near = cells.map((c, k) => ({ k, d: Math.hypot(c.x - o.x, c.y - o.y) })).sort((a, b) => a.d - b.d || a.k - b.k);
  const rank = new Array<number>(cells.length);
  near.forEach(({ k }, i) => {
    rank[k] = i;
  });
  return rank;
}

/**
 * When each of the line's driver's wins lights, `ks` being their places in the drawing (`outward`), in round order:
 * spread over the line's typing, each no sooner than its own line has drawn, and never before the one before it.
 */
export function winTimes(ks: number[], chars: number): number[] {
  const span = lineEndAt(chars) - ENTRANCE.typeAt;
  let last = 0;
  return ks.map((k, i) => {
    last = Math.max(last, ENTRANCE.typeAt + Math.round((i / ks.length) * span), lineAt(k) + ENTRANCE.draw);
    return last;
  });
}

/** The lens's small line for a track: "Antonelli, Mercedes", or the race's day before it's run. */
export function trackLine(track: Pick<MapTrack, "winner" | "day">): string {
  if (track.winner) return `${track.winner.surname}, ${track.winner.team}`;
  return track.day ? `Coming up, ${shortDate(track.day)}` : "Coming up";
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

/**
 * The headline for each point of the year. The line under it is the engineer's (`engineerLine`).
 */
export function mapWords(args: {
  state: MapState;
  briefing: Pick<Briefing, "title" | "eyebrow" | "picture">;
  season: number;
  parked: MapTrack | null;
}): { headline: string } {
  const { state, briefing, parked } = args;
  if (state.kind === "off") return { headline: `The ${args.season} season, track by track.` };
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
    return { headline };
  }
  return { headline: `${briefing.title}.` };
}

// Words a headline's first line never ends on, since they lead into the next: short lowercase ones ("the", "in", "for")
// and a few longer ones ("Qatar, this" over "Sunday." read as two thoughts)
const WEAK_END = /^(?:[a-z]{1,3}|this|that|from|with|into)$/;
const MARK_END = /[,:;]$/;

/**
 * A headline's two lines as set from 1100px, where it sits as wide as its longer line beside the ask box (the craft
 * pass, round 5): split where the longer line is shortest, never after a word that leads into the next, a tie going
 * to a break after a comma or colon. "The 2026 season," over "track by track.", "Verstappen wins" over "in Abu
 * Dhabi.", "Abu Dhabi: the result" over "is coming in." (after the colon its second line would be 24 characters, not
 * 21). One word stays one line, and a no-break space holds its words together.
 */
export function headlineLines(text: string): string[] {
  const words = text.trim().split(/ +/);
  let best: { at: number; long: number; mark: boolean } | null = null;
  for (let at = 1; at < words.length; at++) {
    const end = words[at - 1];
    if (WEAK_END.test(end)) continue;
    const long = Math.max(words.slice(0, at).join(" ").length, words.slice(at).join(" ").length);
    const mark = MARK_END.test(end);
    if (!best || long < best.long || (long === best.long && mark && !best.mark)) best = { at, long, mark };
  }
  return best ? [words.slice(0, best.at).join(" "), words.slice(best.at).join(" ")] : [words.join(" ")];
}

/** The briefing's first line that doesn't repeat the headline (race week's RACE WEEK line does), or null. */
export function openingLine<L extends Pick<BriefingLine, "tag">>(lines: L[]): L | null {
  return lines.find((l) => l.tag !== "RACE WEEK") ?? null;
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The tracks (indexes, in round order) the line's driver won: the calendar's winner its call names, whole words only
 * as `raceNamer` matches (the calendar's winner has no code or ref). Two named: the one who won for the face's team,
 * then the one whose name starts with its code; still two, or none, lights nothing.
 */
export function winsOf(line: Pick<BriefingLine, "call" | "drivers"> | null, tracks: MapTrack[]): number[] {
  if (!line) return [];
  const face = line.drivers[0];
  const said = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}])${reEscape(s)}(?![\\p{L}\\p{N}])`, "u").test(line.call);
  let who = [...new Set(tracks.flatMap((t) => (t.winner ? [t.winner.surname] : [])))].filter(said);
  const narrow = (keep: (s: string) => boolean) => {
    const kept = who.filter(keep);
    if (kept.length) who = kept;
  };
  if (who.length > 1 && face?.teamId) {
    const team = face.teamId;
    narrow((s) => tracks.some((t) => t.winner?.surname === s && t.winner.teamRef === team));
  }
  if (who.length > 1 && face) {
    narrow((s) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().startsWith(face.code));
  }
  return who.length === 1 ? tracks.flatMap((t, i) => (t.winner?.surname === who[0] ? [i] : [])) : [];
}

/**
 * The engineer's line under the headline: the briefing's opening line, then an invitation in its voice ("Tap" on a
 * phone) that says what a click asks (the craft pass, round 3, S5: "it" pointed at the title while a click asks about
 * a race). In race week and after a race it names the race the lens parks on, as the field's own offer does: what to
 * expect before it, how it was won after. Else any track: how that race was won once every track has a winner, about
 * that race before. No tracks, no invitation. With it, the tracks its driver won, which light as it types.
 */
export function engineerLine(
  lines: Pick<BriefingLine, "tag" | "call" | "drivers">[],
  tracks: MapTrack[],
  parked: Pick<MapTrack, "race" | "winner"> | null = null,
): { text: string; phoneText: string; wins: number[] } {
  const line = openingLine(lines);
  const invite = (verb: string) => {
    if (parked) {
      // The race's name kept on one line with its "the" (no line ending "Click the")
      const race = `the ${shortRace(parked.race)}`.replace(/ /g, "\u00a0");
      return `${verb} ${race} to ask me ${parked.winner ? "how it was won." : "what to expect."}`;
    }
    if (!tracks.length) return "";
    return `${verb} any track to ask me ${tracks.every((t) => t.winner) ? "how that race was won." : "about that race."}`;
  };
  const say = (verb: string) => [line?.call ?? "", invite(verb)].filter(Boolean).join(" ");
  return { text: say("Click"), phoneText: say("Tap"), wins: winsOf(line, tracks) };
}

/** A name as a whole word, as `raceNamer` and `winsOf` match names. */
const wholeWord = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${reEscape(name)}(?![\\p{L}\\p{N}])`, "u");

/** The grounds the line's key name sits on (globals.css): the ask box's `map-ink` and the light page's `map-chalk`. */
export const KEY_GROUNDS = { box: "#15171B", page: "#E6E8E8" } as const;

/**
 * The map's key in the engineer's line (the craft pass, round 3, S3): the driver whose wins it lights, as the line
 * names them, so the words and the day map share one colour story. Their team's colour (for the dark ask box) and its
 * darker shade (for the light page, as the day map's lit wins settle), each only where it reads as text at the line's
 * size, 4.5:1 (DESIGN.md: Red Bull's and Ferrari's colours only as large text, Audi's never); else null, and the name
 * keeps the line's own colour. None when the line lights nothing or doesn't name that driver.
 */
export function lineKey(
  text: string,
  wins: number[],
  tracks: MapTrack[],
): { name: string; color: string | null; dark: string | null } | null {
  const winner = wins.length ? tracks[wins[0]]?.winner : null;
  if (!winner || !wholeWord(winner.surname).test(text)) return null;
  const color = tracks[wins[0]].color;
  const dark = getTeamDarkHexColor(winner.teamRef);
  return {
    name: winner.surname,
    color: contrastRatio(color, KEY_GROUNDS.box) >= 4.5 ? color : null,
    dark: contrastRatio(dark, KEY_GROUNDS.page) >= 4.5 ? dark : null,
  };
}

/** The line split round its key's name (its first mention), each part with where it starts in the line. */
export function lineParts(text: string, name: string | null): { text: string; from: number; key: boolean }[] {
  const at = name ? text.search(wholeWord(name)) : -1;
  if (!name || at < 0) return [{ text, from: 0, key: false }];
  const end = at + name.length;
  return [
    { text: text.slice(0, at), from: 0, key: false },
    { text: name, from: at, key: true },
    { text: text.slice(end), from: end, key: false },
  ].filter((p) => p.text);
}

/**
 * What the ask box offers before anyone types: in race week and after a race, the parked race's own question (how
 * it was won, what to know before it), which goes one step past what the headline and the lens already say; in the
 * off-season, the briefing's first question (the title). An empty box asks it.
 */
export function askPlaceholder(state: MapState, parked: MapTrack | null, chips: string[]): string {
  if (state.kind !== "off" && parked) return trackQuestion(parked);
  return chips[0] ?? "Ask anything about Formula 1";
}

/** What the ask box offers, and whether an empty Ask sends it. */
export type AskOffer = { text: string; askable: boolean };
/** The field's words while an answer is open and no other track is pointed at (an empty Ask sends nothing). */
export const FOLLOW_UP = "Ask a follow-up";

/**
 * The field's offer: the pointed track's question, unless it's the one the open answer answers (a phone's tap holds
 * its track, and a laptop's mouse may rest on the track it clicked); with an answer open, a follow-up; else the box's
 * own offer. `asked` is the open answer's question (use-chat trims what it sends, so a track's question matches).
 */
export function askOffer(pointed: MapTrack | null, asked: string | null, idle: AskOffer): AskOffer {
  const question = pointed ? trackQuestion(pointed) : null;
  if (question && question !== asked) return { text: question, askable: true };
  return asked != null ? { text: FOLLOW_UP, askable: false } : idle;
}

/** The latest question in a thread and its answer, if one has come (an answer that failed before it began has none). */
export function lastExchange<M extends { role: "user" | "assistant" }>(messages: M[]): { question: M | null; answer: M | null } {
  const last = messages[messages.length - 1];
  if (!last) return { question: null, answer: null };
  if (last.role === "user") return { question: last, answer: null };
  const before = messages[messages.length - 2];
  return { question: before?.role === "user" ? before : null, answer: last };
}
