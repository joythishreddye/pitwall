import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import type { Briefing } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import { contrastRatio } from "./contrast";
import {
  ASK_ANYTHING,
  NEUTRAL_TRACK,
  askPlaceholder,
  besideWindow,
  dayLabel,
  drawDelay,
  fitScale,
  hasTails,
  labelTop,
  laptopLayout,
  lastExchange,
  lensCeiling,
  lensColor,
  lensMargin,
  lineWeights,
  mapState,
  mapTracks,
  mapWords,
  medianScale,
  nearestIndex,
  onTracks,
  parkedIndex,
  phoneLayout,
  phoneOrder,
  placeOf,
  roundLine,
  scrollFor,
  scrollLens,
  shortRace,
  startIndex,
  trackLine,
  trackQuestion,
  withRaceWinner,
  wonColor,
  type Box,
  type Cell,
  type LabelBox,
  type MapState,
  type MapTrack,
} from "./season-map";

type RaceWinner = [surname: string, teamRef: string, team: string, grid?: number | null];

function race(id: number, round: number, name: string, circuit: string, winner?: RaceWinner): RaceCalendarItem {
  return {
    id,
    season: 2026,
    round,
    name,
    date: `2026-03-${String(round).padStart(2, "0")}`,
    local_date: null,
    time: null,
    url: null,
    circuit: { name: circuit, location: null, country: null, lat: null, lng: null },
    winner: winner
      ? { surname: winner[0], forename: "", constructor_ref: winner[1], constructor_name: winner[2], grid: winner[3] }
      : null,
  };
}

const RACES = [
  race(176, 3, "Japanese Grand Prix", "Suzuka Circuit", ["Antonelli", "mercedes", "Mercedes"]),
  race(174, 1, "Australian Grand Prix", "Albert Park Grand Prix Circuit", ["Russell", "mercedes", "Mercedes", 1]),
  race(999, 2, "Nowhere Grand Prix", "Circuit Nowhere"),
  race(1388, 23, "Abu Dhabi Grand Prix", "Yas Marina Circuit"),
  race(195, 22, "Qatar Grand Prix", "Lusail International Circuit"),
];

const box = (w: number, h: number): Box => ({ cx: 0, cy: 0, w, h });

const winner = (surname = "Antonelli", grid: number | null = 1) => ({
  surname,
  team: "Mercedes",
  teamRef: "mercedes",
  grid,
});

function track(round: number, name: string, won: MapTrack["winner"] = null): MapTrack {
  return { id: round, season: 2026, round, race: name, d: "M0 0", turn: 0, day: "2026-12-06", winner: won, color: NEUTRAL_TRACK };
}

describe("mapState", () => {
  it("reads the three points of the year from the briefing's picture", () => {
    expect(mapState({ phase: null, picture: { kind: "title_fight", title: "", season: 2026, afterRound: 23, drivers: [] } })).toEqual({
      kind: "off",
      season: 2026,
    });
    expect(mapState({ phase: null, picture: { kind: "podium", title: "", raceId: 1388, podium: [] } })).toEqual({
      kind: "after",
      raceId: 1388,
    });
    const week = mapState({
      phase: "countdown",
      picture: {
        kind: "sessions",
        title: "",
        circuit: "Albert Park Grand Prix Circuit",
        raceStart: "2027-03-07T04:00:00Z",
        raceStartText: "Sat 6 Mar, 8:00 pm PST",
        sessions: [],
      },
    });
    // The season is the race's own year (the UTC instant), even when the reader's day is the year before
    expect(week).toMatchObject({ kind: "week", season: 2027, circuit: "Albert Park Grand Prix Circuit", stale: false });
  });

  it("marks race week stale only while it says the race is on or its result is coming, once validUntil has passed", () => {
    const sessions = {
      kind: "sessions" as const,
      title: "",
      circuit: "Yas Marina Circuit",
      raceStart: "2026-12-06T13:00:00Z",
      raceStartText: "Sun 6 Dec, 5:00 am PST",
      sessions: [],
    };
    expect(mapState({ phase: "under_way", picture: sessions }, true)).toMatchObject({ stale: true });
    expect(mapState({ phase: "results_soon", picture: sessions }, true)).toMatchObject({ stale: true });
    expect(mapState({ phase: "countdown", picture: sessions }, true)).toMatchObject({ stale: false });
    expect(mapState({ phase: "under_way", picture: sessions }, false)).toMatchObject({ stale: false });
  });
});

describe("mapTracks", () => {
  it("keeps races with an outline, in round order, with the winner's team colour or a neutral grey", () => {
    const tracks = mapTracks(RACES);
    expect(tracks.map((t) => t.round)).toEqual([1, 3, 22, 23]);
    expect(tracks[0].winner).toEqual({ surname: "Russell", team: "Mercedes", teamRef: "mercedes", grid: 1 });
    expect(tracks[0].color).toBe(getTeamHexColor("mercedes"));
    expect(tracks[3].winner).toBeNull();
    expect(tracks[3].color).toBe(NEUTRAL_TRACK);
    expect(tracks.every((t) => t.d.startsWith("M"))).toBe(true);
  });

  it("carries where the winner started: the pit lane stays 0, and null when the API doesn't say", () => {
    const [pitLane] = mapTracks([race(1, 1, "Qatar Grand Prix", "Lusail International Circuit", ["A", "audi", "Audi", 0])]);
    expect(pitLane.winner?.grid).toBe(0);
    // No grid key at all (an older API), and an explicit null
    expect(mapTracks(RACES)[1].winner?.grid).toBeNull();
    const [unknown] = mapTracks([race(1, 1, "Qatar Grand Prix", "Lusail International Circuit", ["A", "audi", "Audi", null])]);
    expect(unknown.winner?.grid).toBeNull();
  });

  it("takes the race's day at the circuit when it differs from the UTC date", () => {
    const vegas = { ...race(1, 21, "Las Vegas Grand Prix", "Las Vegas Strip Street Circuit"), date: "2026-11-22" };
    expect(mapTracks([vegas])[0].day).toBe("2026-11-22");
    expect(mapTracks([{ ...vegas, local_date: "2026-11-21" }])[0].day).toBe("2026-11-21");
  });

  it("draws every race of the saved 2026 calendar", () => {
    const calendar = JSON.parse(
      readFileSync(join(process.cwd(), "e2e/fixtures/api/seasons-2026-races.json"), "utf8"),
    ) as RaceCalendarItem[];
    expect(mapTracks(calendar)).toHaveLength(calendar.length);
  });
});

describe("parkedIndex", () => {
  const tracks = mapTracks(RACES);
  const week = (circuit: string): MapState => ({
    kind: "week",
    season: 2026,
    circuit,
    raceStart: "",
    phase: "countdown",
    stale: false,
  });

  it("parks after a race on that race, in race week on the next race's circuit, nowhere in the off-season", () => {
    expect(parkedIndex(tracks, { kind: "after", raceId: 1388 })).toBe(3);
    expect(parkedIndex(tracks, week("Lusail International Circuit"))).toBe(2);
    expect(parkedIndex(tracks, { kind: "off", season: 2026 })).toBeNull();
    expect(parkedIndex(tracks, { kind: "after", raceId: 1 })).toBeNull();
    expect(parkedIndex(tracks, week("Circuit Nowhere"))).toBeNull();
  });

  it("still parks on the week's circuit once the calendar names its winner", () => {
    expect(parkedIndex(tracks, week("Suzuka Circuit"))).toBe(1);
  });
});

describe("fitScale", () => {
  it("fits the box's longer side, and a turned box by its turned extent", () => {
    expect(fitScale(box(200, 100), 0, 100, 100)).toBe(0.5);
    expect(fitScale(box(100, 100), 90, 50, 100)).toBeCloseTo(0.5);
    expect(fitScale(box(100, 100), 45, 100, 100)).toBeCloseTo(1 / Math.SQRT2);
    // Past a quarter turn, either way
    expect(fitScale(box(200, 100), -96, 100, 100)).toBeCloseTo(fitScale(box(200, 100), 84, 100, 100));
    expect(fitScale(box(200, 100), 90, 50, 100)).toBeCloseTo(0.5);
    expect(fitScale(box(0, 0), 0, 100, 100)).toBe(0);
  });
});

describe("lineWeights and drawDelay", () => {
  it("draws five contours and the line at their own widths for a median scale of 0.3", () => {
    const { contours, line } = lineWeights(0.3);
    expect(contours).toHaveLength(5);
    [44, 35, 26, 18, 10].forEach((width, i) => expect(contours[i]).toBeCloseTo(width));
    expect(line).toBeCloseTo(2.2);
  });

  it("scales the contours and the line with the map", () => {
    for (const times of [0.5, 2]) {
      const { contours, line } = lineWeights(0.3 * times);
      [44, 35, 26, 18, 10].forEach((width, i) => expect(contours[i]).toBeCloseTo(width * times));
      expect(line).toBeCloseTo(2.2 * times);
    }
  });

  it("starts each round's line 45ms after the one before", () => {
    expect([1, 2, 23].map(drawDelay)).toEqual([45, 90, 1035]);
  });
});

const TOP = 84;
const ROOM = { width: 1440, height: 900, top: TOP, words: 274 };
const SQUARISH = Array.from({ length: 23 }, (_, i) => box(380 + (i % 5) * 20, 420 - (i % 4) * 30));

/** The column count, read back from the cells: the first row ends where x stops rising. */
const columns = (cells: Cell[]) => cells.findIndex((c, i) => i > 0 && c.x < cells[i - 1].x);

/** A turned, scaled box's upright bounds on the field. */
function bounds(b: Box, c: Cell) {
  const a = Math.abs((c.rot * Math.PI) / 180);
  const w = (b.w * Math.cos(a) + b.h * Math.sin(a)) * c.s;
  const h = (b.w * Math.sin(a) + b.h * Math.cos(a)) * c.s;
  return { w, h, left: c.x - w / 2, right: c.x + w / 2, top: c.y - h / 2, bottom: c.y + h / 2 };
}

// The room each window leaves: under the top bar and over the headline (two lines at 1440, more on a tablet)
describe.each([
  { width: 1910, height: 950, words: 204, cols: 8 },
  { width: 1440, height: 900, words: 274, cols: 8 },
  { width: 1280, height: 720, words: 263, cols: 8 },
  { width: 768, height: 1024, words: 330, cols: 6 },
])("laptopLayout at $width x $height", ({ width, height, words, cols }) => {
  const room = { width, height, top: TOP, words };
  const layout = laptopLayout(SQUARISH, room);
  const { cells, r } = layout;
  const rows = Math.ceil(23 / cols);
  const lastRow = cells.slice((rows - 1) * cols);
  const wide = (c: Cell) => c.halfW / 0.54;
  const tall = (c: Cell) => c.halfH / 0.54;
  const ch = tall(cells[0]);

  it("has this many columns, its rows filling the width and the short last one centred", () => {
    expect(columns(cells)).toBe(cols);
    cells.forEach((c) => expect(wide(c)).toBeCloseTo(width / cols));
    expect(lastRow.length).toBeLessThan(cols);
    const middle = (lastRow[0].x + lastRow[lastRow.length - 1].x) / 2;
    expect(Math.abs(middle - width / 2)).toBeLessThanOrEqual(0.04 * wide(lastRow[0]));
  });

  it("sets the tracks in round order, each a little off its cell's middle", () => {
    expect(cells).toHaveLength(23);
    cells.forEach((c, i) => {
      const row = Math.floor(i / cols);
      if (i % cols) expect(c.x).toBeGreaterThan(cells[i - 1].x);
      expect(Math.abs(c.y - TOP - (row + 0.5) * ch)).toBeLessThanOrEqual(0.04 * ch + 1e-9);
      expect(Math.abs(c.rot)).toBeLessThanOrEqual(8);
    });
  });

  it("fits every turned track inside 74% of its cell, as big as that allows", () => {
    cells.forEach((c, i) => {
      const { w, h } = bounds(SQUARISH[i], c);
      expect(Math.max(w / (wide(c) * 0.74), h / (ch * 0.74))).toBeCloseTo(1, 9);
    });
  });

  it("never lets two tracks' boxes overlap", () => {
    const all = cells.map((c, i) => bounds(SQUARISH[i], c));
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        expect(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top).toBe(true);
      }
    });
  });

  it("keeps every track under the top bar, and the lens on any of them off the headline's letters", () => {
    cells.forEach((c, i) => {
      expect(bounds(SQUARISH[i], c).top).toBeGreaterThanOrEqual(TOP);
      // The ring is 5px outside the lens, and the capitals start a tenth of the headline's size (at least 52px) down
      expect(c.y + r + 5).toBeLessThanOrEqual(height - words + 11);
    });
  });

  it("sizes the lens at 74% of the cell's smaller side, and keeps the field's height", () => {
    expect(r).toBe(Math.round(Math.max(84, Math.min(170, Math.min(width / cols, ch) * 0.74))));
    expect(layout.height).toBe(height);
  });

  it("lays the same map every time", () => {
    expect(laptopLayout(SQUARISH, room)).toEqual(layout);
  });

  it("has every point of the grid on a track, and nothing past it", () => {
    const at = (x: number, y: number) => onTracks(cells, x, y);
    for (let x = 1; x < width; x += 13) {
      for (let y = TOP + 0.05 * ch; y < TOP + (rows - 1.05) * ch; y += 13) expect(at(x, y), `${x}, ${y}`).toBe(true);
    }
    // Beside the short last row, over the headline and up in the top bar
    expect(at(10, TOP + (rows - 0.5) * ch)).toBe(false);
    expect(at(width / 2, height - words / 2)).toBe(false);
    expect(at(width / 2, 20)).toBe(false);
  });
});

describe("laptopLayout and a longer headline", () => {
  it("gives a one-line headline's room to the tracks", () => {
    const at = (words: number) => laptopLayout(SQUARISH, { width: 1910, height: 950, top: TOP, words });
    expect(at(204).r).toBeGreaterThan(at(294).r);
    expect(at(204).cells[22].y).toBeGreaterThan(at(294).cells[22].y);
  });
});

describe("an outline the map stands upright", () => {
  const wide = { ...box(400, 200), turn: -90 };

  it("turns Madring a quarter, as the mockup draws it, and no other circuit", () => {
    const [spain, japan] = mapTracks([
      race(1, 14, "Spanish Grand Prix", "Madring", ["Antonelli", "mercedes", "Mercedes", 2]),
      race(2, 15, "Japanese Grand Prix", "Suzuka Circuit"),
    ]);
    expect([spain.turn, japan.turn]).toEqual([-90, 0]);
  });

  it("adds the small tilt to the turn and fits the turned shape", () => {
    const upright = box(200, 400);
    const turned = [laptopLayout([wide], ROOM), phoneLayout([wide], 390)];
    const plain = [laptopLayout([upright], ROOM), phoneLayout([upright], 390)];
    turned.forEach((layout, i) => {
      expect(layout.cells[0].rot).toBe(plain[i].cells[0].rot - 90);
      expect(layout.cells[0].s).toBeCloseTo(plain[i].cells[0].s, 9);
    });
  });
});

describe("laptopLayout in a very short window", () => {
  it("keeps the lens big enough for its longest label", () => {
    expect(laptopLayout(SQUARISH, { ...ROOM, width: 1280, height: 640 }).r).toBe(84);
  });

  // The page is never under 640px tall; a tablet's headline can take four lines
  it.each([
    [1366, 640, 274],
    [1280, 640, 262],
    [1024, 640, 250],
    [768, 640, 356],
  ])("keeps that lens off the headline's letters at %i x %i", (width, height, words) => {
    const { cells, r } = laptopLayout(SQUARISH, { width, height, top: TOP, words });
    expect(r).toBe(84);
    cells.forEach((c) => {
      expect(c.s).toBeGreaterThan(0);
      expect(c.y + r + 5).toBeLessThanOrEqual(height - words + 11);
    });
  });
});

describe("laptopLayout on a big screen", () => {
  it("never makes the lens wider than a 170px radius", () => {
    expect(laptopLayout(SQUARISH, { ...ROOM, width: 2560, height: 1440 }).r).toBe(170);
  });
});

describe("startIndex", () => {
  const run = (...won: boolean[]) => won.map((w) => ({ winner: w ? winner() : null }));

  it("opens on round 13 of 23 once every race has run", () => {
    expect(startIndex(run(...Array.from({ length: 23 }, () => true)))).toBe(12);
    expect(startIndex(run(true))).toBe(0);
  });

  it("opens on the last race run when some are still to come", () => {
    expect(startIndex(run(true, true, true, false, false))).toBe(2);
    // A gap in the results doesn't stop it short
    expect(startIndex(run(true, false, true, false))).toBe(2);
  });

  it("opens on the first track when none has run, or there are none", () => {
    expect(startIndex(run(false, false, false))).toBe(0);
    expect(startIndex([])).toBe(0);
  });
});

describe("phoneLayout and phoneOrder", () => {
  it("stacks one track per row, zigzagging, and grows the field to hold them", () => {
    const layout = phoneLayout(Array.from({ length: 23 }, () => box(400, 300)), 390);
    expect(layout.cells[0].x).toBeLessThan(195);
    expect(layout.cells[1].x).toBeGreaterThan(195);
    expect(layout.cells[1].y - layout.cells[0].y).toBe(234);
    expect(layout.height).toBeGreaterThan(layout.cells[22].y);
    expect(layout.r).toBe(133);
  });

  it("puts the parked race first", () => {
    expect(phoneOrder(4, null)).toEqual([0, 1, 2, 3]);
    expect(phoneOrder(4, 3)).toEqual([3, 0, 1, 2]);
  });
});

describe("scrollLens", () => {
  const cells = [0, 1, 2, 3].map((i) => ({ x: i % 2 ? 300 : 100, y: 200 + i * 200 }));
  const at = (scrollY: number, resting = false) =>
    scrollLens(cells, { fieldTop: 100, scrollY, maxScroll: 600, viewport: 800, resting });

  it("starts on the first track and reaches the last as the page ends", () => {
    expect(at(0).y).toBe(236);
    expect(at(600).y).toBe(800);
    expect(at(600).index).toBe(3);
  });

  it("glides x between two tracks and settles on the nearest when the scroll rests", () => {
    const mid = at(150);
    expect(mid.x).toBeGreaterThan(100);
    expect(mid.x).toBeLessThan(300);
    const rest = at(150, true);
    expect([100, 300]).toContain(rest.x);
    expect(rest.y % 200).toBe(0);
  });
});

describe("scrollLens and scrollFor on a phone's column", () => {
  const { cells, height } = phoneLayout(Array.from({ length: 23 }, () => box(400, 300)), 390);
  // A 390x844 phone: the field starts under the top bar, and the page goes on a little past it
  const room = { fieldTop: 60, viewport: 844, maxScroll: 60 + height + 100 - 844 };
  const lens = (scrollY: number, resting: boolean) => scrollLens(cells, { ...room, scrollY, resting });

  it("puts the lens on a track when the page is scrolled to where scrollFor says", () => {
    cells.forEach((cell, i) => {
      const scrollY = scrollFor(cells, i, room);
      expect(scrollY).toBeGreaterThanOrEqual(0);
      expect(scrollY).toBeLessThanOrEqual(room.maxScroll);
      expect(lens(scrollY, false).index).toBe(i);
      expect(lens(scrollY, true)).toEqual({ x: cell.x, y: cell.y, index: i });
    });
  });

  it("brings a track to 42% of the screen, or nearer the foot only at the column's end", () => {
    cells.forEach((cell, i) => {
      const down = (room.fieldTop + cell.y - scrollFor(cells, i, room)) / room.viewport;
      // The first can't come down to it, and the page runs out under the last third, which stop a little lower
      if (i > 0 && i < 15) expect(down, `track ${i}`).toBeCloseTo(0.42, 1);
      expect(down, `track ${i}`).toBeLessThan(0.65);
    });
  });

  it("reaches the last track at the end of the scroll", () => {
    expect(lens(room.maxScroll, false).index).toBe(22);
    expect(lens(room.maxScroll, false).y).toBeCloseTo(cells[22].y);
  });

  it("settles on whichever track is nearer once the scroll rests", () => {
    const from = scrollFor(cells, 5, room);
    const step = scrollFor(cells, 6, room) - from;
    expect(lens(from + step * 0.3, true)).toEqual({ x: cells[5].x, y: cells[5].y, index: 5 });
    expect(lens(from + step * 0.7, true)).toEqual({ x: cells[6].x, y: cells[6].y, index: 6 });
  });
});

describe("labelTop and lensMargin", () => {
  // "Round 21", "Las Vegas GP" and "Verstappen, from pole" as a browser measures them, the longest of the season's
  const label: LabelBox = {
    tall: 67,
    lines: [
      { half: 27, top: 2, bottom: 18 },
      { half: 61, top: 18, bottom: 46 },
      { half: 73, top: 47, bottom: 65 },
    ],
  };
  const EDGE = 8;
  /** How far the label's furthest corner is past the lens's edge; under 0 when it's inside. */
  const past = (r: number, off = 0, under = 0) => {
    const top = labelTop(label, r, off, under);
    return Math.max(
      ...label.lines.flatMap((l) => [l.top, l.bottom].map((y) => Math.hypot(l.half + off, top + y) - r)),
    );
  };

  it("sits where the mockup puts it when the lens has the room", () => {
    // His window's lens, and the race it parks on there
    for (const r of [138, 168]) expect(labelTop(label, r)).toBeCloseTo(Math.min(r * 0.36, r * 0.84 - 67), 5);
  });

  it("moves up in a small lens until every line is inside", () => {
    for (const r of [80, 88, 95, 102, 110, 120, 128]) {
      expect(past(r), `radius ${r}`).toBeLessThan(0.01);
      expect(labelTop(label, r)).toBeLessThanOrEqual(r * 0.84 - 67);
    }
  });

  it("keeps every line inside right up to the nearest the lens may come to the window's side", () => {
    for (const r of [88, 128, 138]) {
      const margin = lensMargin(label, r, EDGE);
      for (const x of [margin, margin + 10, margin + 30, margin + 80]) {
        // The label's middle stops where its longest line is EDGE from the side
        const off = Math.max(0, 73 + EDGE - x);
        expect(past(r, off), `radius ${r}, ${x}px from the side`).toBeLessThan(0.01);
      }
    }
  });

  it("lets a laptop's lens closer to the side than its outer tracks, so it's still centred on each", () => {
    for (const room of [ROOM, { ...ROOM, width: 1910, height: 950, words: 204 }]) {
      const { cells, r } = laptopLayout(Array.from({ length: 23 }, () => box(400, 300)), room);
      const outer = Math.min(...cells.map((c) => Math.min(c.x, room.width - c.x)));
      expect(lensMargin(label, r, EDGE)).toBeLessThan(outer);
    }
  });

  it("stops the lens by the window's side where the nearest track's label fits, and nowhere else", () => {
    // Two tracks a row apart, the second further in with a longer label
    const cells = [{ x: 90, y: 100 }, { x: 60, y: 300 }, { x: 400, y: 100 }, { x: 400, y: 300 }];
    const margins = [30, 70, 30, 70];
    const at = (x: number, y: number) => besideWindow(cells, margins, { x, y }, 500);
    expect(at(1, 100)).toBe(30);
    expect(at(1, 300)).toBe(70);
    expect(at(499, 300)).toBe(430);
    expect(at(250, 200)).toBe(250);
    // Between the rows: whichever track is nearest once it has stopped, its label has the room
    for (let y = 100; y <= 300; y += 5) {
      const x = at(1, y);
      expect(x, `at ${y}`).toBeGreaterThanOrEqual(margins[nearestIndex(cells, x, y)]);
    }
  });

  it("stays with the track when the lens sits under it, and inside the lens by the window's side too", () => {
    // As far under as the top bar's words ever keep a lens
    for (const under of [10, 35]) {
      for (const r of [84, 128, 150]) {
        expect(labelTop(label, r, 0, under)).toBeCloseTo(labelTop(label, r) - under, 5);
        const margin = lensMargin(label, r, EDGE);
        for (const x of [margin, margin + 10, margin + 30, margin + 80]) {
          const off = Math.max(0, 73 + EDGE - x);
          expect(past(r, off, under), `radius ${r}, ${x}px from the side, ${under}px under`).toBeLessThan(0.01);
        }
      }
    }
  });

  it("keeps the lens's ring off the top bar's words, and level with the top row where there are none", () => {
    // The wordmark's box ends at 155 and the links' starts at 1083, both 57px down; the top row's highest track is at 166
    const bar = { logo: 155, links: 1083, foot: 57 };
    const reach = 126;
    const at = (x: number) => lensCeiling(166, bar, x, reach);
    expect(at(620)).toBe(166);
    // Right under them, its ring touches their foot
    expect(at(90)).toBe(57 + reach);
    expect(at(1240)).toBe(57 + reach);
    for (let x = 0; x <= 1440; x += 3) {
      // How far the lens's middle is from each box, which runs to the window's side
      const gap = (aside: number) => Math.hypot(Math.max(0, aside), at(x) - bar.foot);
      expect(Math.min(gap(x - bar.logo), gap(bar.links - x)), `at ${x}`).toBeGreaterThanOrEqual(reach - 1e-9);
      // Going along, it slides round their corners: no step
      expect(Math.abs(at(x + 1) - at(x)), `a step at ${x}`).toBeLessThan(2);
    }
  });

  it("leaves the lens on its track in a window whose top row is already clear of the bar", () => {
    const bar = { logo: 155, links: 2203, foot: 57 };
    for (const x of [90, 1280, 2400]) expect(lensCeiling(259, bar, x, 175)).toBe(259);
  });

  it("gives an answer even for a lens too small for the label", () => {
    expect(Number.isFinite(labelTop(label, 40))).toBe(true);
    expect(lensMargin(label, 40, EDGE)).toBeCloseTo(81);
  });
});

describe("nearestIndex and medianScale", () => {
  it("finds the nearest track and the middle scale", () => {
    const cells = [
      { x: 0, y: 0, s: 0.2 },
      { x: 100, y: 0, s: 0.5 },
      { x: 0, y: 100, s: 0.3 },
    ];
    expect(nearestIndex(cells, 90, 10)).toBe(1);
    expect(medianScale(cells)).toBe(0.3);
    expect(medianScale([])).toBe(0.3);
  });
});

describe("the words on a track", () => {
  const won = (grid: number | null) => track(4, "Miami Grand Prix", winner("Antonelli", grid));
  const ahead = track(22, "Qatar Grand Prix");

  it("shortens a Grand Prix to GP, so the race's name fits the lens", () => {
    expect(shortRace("United States Grand Prix")).toBe("United States GP");
    expect(shortRace("Bahrain Grand Prix in Malaysia")).toBe("Bahrain GP in Malaysia");
    expect(shortRace("Sprint")).toBe("Sprint");
  });

  it("writes a race's day with its weekday and no leading zero", () => {
    expect(dayLabel("2026-12-06")).toBe("Sun 6 Dec");
    expect(dayLabel("2026-11-29")).toBe("Sun 29 Nov");
    expect(dayLabel("2026-03-14")).toBe("Sat 14 Mar");
  });

  it("has no day for a missing or unreadable one", () => {
    for (const day of [null, "", "not a day", "2026-02-31", "2026-12-06T13:00:00Z"]) expect(dayLabel(day)).toBeNull();
  });

  it("reads the same day whatever the machine's time zone", () => {
    try {
      // The hour it is there at midnight UTC shows the zone did change
      for (const [zone, hour] of [["Pacific/Kiritimati", 14], ["Pacific/Pago_Pago", 13]] as const) {
        vi.stubEnv("TZ", zone);
        expect(new Date("2026-12-06T00:00:00Z").getHours()).toBe(hour);
        expect(dayLabel("2026-12-06")).toBe("Sun 6 Dec");
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("gives the round, with its day only for the race the lens parks on", () => {
    expect(roundLine({ round: 23, day: "2026-12-06" }, true)).toBe("Round 23, Sun 6 Dec");
    expect(roundLine({ round: 23, day: "2026-12-06" }, false)).toBe("Round 23");
    expect(roundLine({ round: 23, day: null }, true)).toBe("Round 23");
  });

  it("names the winner and where he started", () => {
    expect(trackLine(won(1))).toBe("Antonelli, from pole");
    expect(trackLine(won(2))).toBe("Antonelli, from 2nd");
    expect(trackLine(won(19))).toBe("Antonelli, from 19th");
    expect(trackLine(won(0))).toBe("Antonelli, from the pit lane");
  });

  it("names the winner and team when the grid place is unknown", () => {
    expect(trackLine(won(null))).toBe("Antonelli, Mercedes");
  });

  it("gives the day of a race not run, or says it isn't run yet", () => {
    expect(trackLine(ahead)).toBe("Sun 6 Dec");
    expect(trackLine({ winner: null, day: null })).toBe("Not run yet");
  });

  it("asks how the winner won from where he started", () => {
    expect(trackQuestion(won(1))).toBe("How did Antonelli win the Miami Grand Prix from pole?");
    expect(trackQuestion(won(2))).toBe("How did Antonelli win the Miami Grand Prix from second?");
    expect(trackQuestion(won(19))).toBe("How did Antonelli win the Miami Grand Prix from 19th?");
    expect(trackQuestion(won(0))).toBe("How did Antonelli win the Miami Grand Prix from the pit lane?");
    expect(trackQuestion(won(null))).toBe("How did Antonelli win the Miami Grand Prix?");
    // A race already won is asked about as won, even while it's still the week's race
    expect(trackQuestion(won(1), true)).toBe(trackQuestion(won(1)));
  });

  it("asks what to know before a race not run, and last year's about the week's race", () => {
    expect(trackQuestion(ahead)).toBe("What should I know before the Qatar Grand Prix?");
    expect(trackQuestion(track(23, "Abu Dhabi Grand Prix"), true)).toBe("What happened in Abu Dhabi last year?");
    expect(trackQuestion(track(12, "Dutch Grand Prix"), true)).toBe("What happened in the Netherlands last year?");
    expect(trackQuestion(track(18, "United States Grand Prix"), true)).toBe(
      "What happened in the United States last year?",
    );
  });

  it("takes the place from the race's name", () => {
    expect(placeOf("Abu Dhabi Grand Prix")).toBe("Abu Dhabi");
    expect(placeOf("Bahrain Grand Prix in Malaysia")).toBe("Bahrain");
    expect(placeOf("Mexico City Grand Prix")).toBe("Mexico City");
  });

  it("names a place, not an adjective, for a race named after its country", () => {
    expect(placeOf("Australian Grand Prix")).toBe("Australia");
    expect(placeOf("British Grand Prix")).toBe("Britain");
    expect(placeOf("Dutch Grand Prix")).toBe("The Netherlands");
    expect(placeOf("Saudi Arabian Grand Prix")).toBe("Saudi Arabia");
    expect(placeOf("Emilia Romagna Grand Prix")).toBe("Emilia Romagna");
    const calendar = [
      "Australian", "Chinese", "Japanese", "Canadian", "Austrian", "British", "Belgian", "Hungarian",
      "Dutch", "Italian", "Spanish", "Brazilian",
    ];
    for (const adjective of calendar) {
      expect(placeOf(`${adjective} Grand Prix`)).not.toBe(adjective);
    }
  });
});

describe("askPlaceholder", () => {
  const chips = ["How did Antonelli win the 2026 title?", "Who scored points?"];
  const off: MapState = { kind: "off", season: 2026 };
  const after: MapState = { kind: "after", raceId: 23 };
  const week: MapState = {
    kind: "week",
    season: 2026,
    circuit: "Yas Marina Circuit",
    raceStart: "2026-12-06T13:00:00Z",
    phase: "countdown",
    stale: false,
  };
  const ahead = track(23, "Abu Dhabi Grand Prix");
  const won = track(23, "Abu Dhabi Grand Prix", winner("Verstappen", 1));

  it("offers the briefing's first question in the off-season, whatever track is given", () => {
    expect(askPlaceholder(off, null, chips)).toBe(chips[0]);
    expect(askPlaceholder(off, won, chips)).toBe(chips[0]);
    expect(askPlaceholder(off, null, [])).toBe(ASK_ANYTHING);
  });

  it("offers last year at the parked race in race week, and how it was won once it has a winner", () => {
    expect(askPlaceholder(week, ahead, chips)).toBe("What happened in Abu Dhabi last year?");
    expect(askPlaceholder(week, won, chips)).toBe("How did Verstappen win the Abu Dhabi Grand Prix from pole?");
  });

  it("offers how the parked race was won after it", () => {
    expect(askPlaceholder(after, won, chips)).toBe("How did Verstappen win the Abu Dhabi Grand Prix from pole?");
  });

  it("falls back to the briefing's first question, then to anything, with no parked track", () => {
    for (const state of [week, after]) {
      expect(askPlaceholder(state, null, chips)).toBe(chips[0]);
      expect(askPlaceholder(state, null, [])).toBe("Ask anything about Formula 1");
    }
  });
});

describe("mapWords", () => {
  /** 23 rounds, of which those `won` picks have a winner. */
  const calendar = (won: (round: number) => boolean) =>
    Array.from({ length: 23 }, (_, i) => track(i + 1, "Abu Dhabi Grand Prix", won(i + 1) ? winner() : null));
  const sessions = (raceStartText = "Sun 6 Dec, 5:00 am PST"): Briefing["picture"] => ({
    kind: "sessions",
    title: "",
    circuit: "Yas Marina Circuit",
    raceStart: "2026-12-06T13:00:00Z",
    raceStartText,
    sessions: [],
  });
  const weekState = (phase: Briefing["phase"] = "countdown", stale = false): MapState => ({
    kind: "week",
    season: 2026,
    circuit: "Yas Marina Circuit",
    raceStart: "2026-12-06T13:00:00Z",
    phase,
    stale,
  });

  describe("in the off-season", () => {
    const off = (tracks: MapTrack[]) =>
      mapWords({
        state: { kind: "off", season: 2026 },
        briefing: { title: "", picture: { kind: "title_fight", title: "", season: 2026, afterRound: 23, drivers: [] } },
        season: 2026,
        rounds: 23,
        tracks,
        parked: null,
      });

    it("says who won once races have run", () => {
      expect(off(calendar(() => true))).toEqual({
        headline: "The 2026 season, track by track.",
        hint: "Move over a track to see who won there. Tap one to ask about it.",
        phoneHint: "Scroll through the season to see who won where. Tap a track to ask about it.",
      });
    });

    it("says when each is raced before any has run", () => {
      expect(off(calendar(() => false))).toEqual({
        headline: "The 2026 season, track by track.",
        hint: "Move over a track to see when it's raced. Tap one to ask about it.",
        phoneHint: "Scroll through the season to see when each track is raced. Tap a track to ask about it.",
      });
    });
  });

  describe("in race week", () => {
    const week = (
      tracks: MapTrack[],
      parked: MapTrack | null,
      { state = weekState(), picture = sessions(), title = "Abu Dhabi Grand Prix" } = {},
    ) => mapWords({ state, briefing: { title, picture }, season: 2026, rounds: 23, tracks, parked });
    const finale = calendar((round) => round < 23);

    it("offers the rest of the season before its last race", () => {
      expect(week(finale, finale[22])).toEqual({
        headline: "Abu Dhabi, this Sunday.",
        hint: "The last race of 2026. Move over the other tracks to see who won there.",
        phoneHint: "The last race of 2026. Scroll on to see who won the other 22.",
      });
    });

    it("counts the races run so far in mid-season", () => {
      const tracks = calendar((round) => round < 14);
      const madrid = track(14, "Spanish Grand Prix");
      tracks[13] = madrid;
      expect(week(tracks, madrid)).toEqual({
        headline: "Spain, this Sunday.",
        hint: "Round 14 of 23. Move over the other tracks to see who won there.",
        phoneHint: "Round 14 of 23. Scroll on to see who won the first 13.",
      });
    });

    it("has no winners to offer before the season's first race", () => {
      const tracks = calendar(() => false);
      const melbourne = track(1, "Australian Grand Prix");
      tracks[0] = melbourne;
      expect(week(tracks, melbourne)).toEqual({
        headline: "Australia, this Sunday.",
        hint: "The first race of 2026. Move over the other tracks to see when they're raced.",
        phoneHint: "The first race of 2026. Scroll on to see the rest of the season.",
      });
    });

    it("says this week when the start's day can't be read", () => {
      expect(week(finale, finale[22], { picture: sessions("to be confirmed") }).headline).toBe("Abu Dhabi, this week.");
    });

    it.each([
      ["under_way", false, "Abu Dhabi: the race is on."],
      ["results_soon", false, "Abu Dhabi: the result is coming in."],
      ["under_way", true, "Abu Dhabi: checking for the latest."],
      ["results_soon", true, "Abu Dhabi: checking for the latest."],
    ] as const)("heads %s (stale: %s) as %s", (phase, stale, headline) => {
      expect(week(finale, finale[22], { state: weekState(phase, stale) }).headline).toBe(headline);
    });

    it("counts no lone race: after round 1 it's just the first", () => {
      const tracks = calendar((round) => round < 2);
      const shanghai = track(2, "Chinese Grand Prix");
      tracks[1] = shanghai;
      expect(week(tracks, shanghai).phoneHint).toBe("Round 2 of 23. Scroll on to see who won the first.");
    });

    it("takes the place from the briefing's title, and no round, when no track matches", () => {
      expect(week(finale, null, { title: "Dutch Grand Prix" })).toEqual({
        headline: "The Netherlands, this Sunday.",
        hint: "Move over the other tracks to see who won there.",
        phoneHint: "Scroll on to see who won the first 22.",
      });
    });
  });

  describe("after a race", () => {
    const after = (parked: MapTrack | null) =>
      mapWords({
        state: { kind: "after", raceId: parked?.id ?? 23 },
        briefing: {
          title: "Verstappen wins in Abu Dhabi",
          picture: { kind: "podium", title: "", raceId: 23, podium: [] },
        },
        season: 2026,
        rounds: 23,
        tracks: calendar(() => true),
        parked,
      });
    const parked = (round: number, grid: number | null) =>
      track(round, "Abu Dhabi Grand Prix", winner("Verstappen", grid));

    it("says where the winner started and where the race sits in the season", () => {
      const hint = "From fourth on the grid, in the last race of 2026. Tap any track to ask about it.";
      expect(after(parked(23, 4))).toEqual({ headline: "Verstappen wins in Abu Dhabi.", hint, phoneHint: hint });
    });

    it.each([
      [23, 1, "From pole, in the last race of 2026. Tap any track to ask about it."],
      [23, 0, "From the pit lane, in the last race of 2026. Tap any track to ask about it."],
      [23, null, "The last race of 2026. Tap any track to ask about it."],
      [14, 2, "From second on the grid, in round 14 of 23. Tap any track to ask about it."],
      [14, null, "Round 14 of 23. Tap any track to ask about it."],
      [1, 1, "From pole, in the first race of 2026. Tap any track to ask about it."],
    ])("says round %i, won from grid %s", (round, grid, hint) => {
      expect(after(parked(round, grid))).toMatchObject({ hint, phoneHint: hint });
    });

    it("only invites a tap when no track matches the race", () => {
      const hint = "Tap any track to ask about it.";
      expect(after(null)).toEqual({ headline: "Verstappen wins in Abu Dhabi.", hint, phoneHint: hint });
    });
  });
});

const TEAMS = [
  "red_bull", "mercedes", "ferrari", "mclaren", "aston_martin", "alpine",
  "williams", "rb", "sauber", "haas", "audi", "cadillac",
];

describe("hasTails", () => {
  it("is for a hanging letter that can sit over another line, not a comma or the last word", () => {
    expect(hasTails("Verstappen wins in Abu Dhabi.")).toBe(true);
    expect(hasTails("Hadjar wins in Monaco.")).toBe(true);
    expect(hasTails("Norris wins in Hungary.")).toBe(false);
    expect(hasTails("Abu Dhabi, this Sunday.")).toBe(false);
    expect(hasTails("Singapore, this Sunday.")).toBe(true);
  });
});

describe("lensColor", () => {
  const night = "#0D0F13";

  it("lifts Red Bull's and Ferrari's colours until they read on the night", () => {
    for (const own of ["#3671C6", "#E8002D"]) {
      expect(contrastRatio(own, night)).toBeLessThan(4.5);
      expect(contrastRatio(lensColor(own), night)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("leaves Mercedes' and McLaren's as they are", () => {
    for (const ref of ["mercedes", "mclaren"]) expect(lensColor(getTeamHexColor(ref))).toBe(getTeamHexColor(ref));
  });

  it("reads on the night for every team", () => {
    for (const ref of TEAMS) {
      expect(contrastRatio(lensColor(getTeamHexColor(ref)), night), ref).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("wonColor", () => {
  it("keeps a team's own colour where it shows on the light page, else takes its darker shade", () => {
    expect(wonColor("red_bull")).toBe("#3671C6");
    expect(wonColor("mercedes")).toBe(getTeamDarkHexColor("mercedes"));
  });

  it("is at least 3:1 on the light page for every team, and for one with no colour", () => {
    for (const ref of [...TEAMS, "brawn"]) {
      expect(contrastRatio(wonColor(ref), "#E6E8E8"), ref).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("lastExchange", () => {
  const q = (id: string) => ({ id, role: "user" as const });
  const a = (id: string) => ({ id, role: "assistant" as const });
  it("takes the latest question and its answer, or the question alone while none has come", () => {
    expect(lastExchange([])).toEqual({ question: null, answer: null });
    expect(lastExchange([q("1"), a("2"), q("3"), a("4")])).toEqual({ question: q("3"), answer: a("4") });
    // An answer that failed before it began leaves the question on its own, after the last answer
    expect(lastExchange([q("1"), a("2"), q("3")])).toEqual({ question: q("3"), answer: null });
    expect(lastExchange([a("2")])).toEqual({ question: null, answer: a("2") });
  });
});

describe("withRaceWinner", () => {
  // In round order: Australia (174), Japan (176, no grid place), Qatar (195), Abu Dhabi (1388, not run)
  const tracks = mapTracks(RACES);
  const podium = { name: "Max Verstappen", team: "Red Bull", teamId: "red_bull", grid: 4 };

  it("names the race's winner and grid place from the podium when the calendar doesn't yet", () => {
    const out = withRaceWinner(tracks, 1388, podium);
    expect(out[3].winner).toEqual({ surname: "Verstappen", team: "Red Bull", teamRef: "red_bull", grid: 4 });
    expect(out[3].color).toBe(getTeamHexColor("red_bull"));
  });

  it("fills only a missing grid place on a winner the calendar names", () => {
    const out = withRaceWinner(tracks, 176, podium);
    expect(out[1]).toEqual({ ...tracks[1], winner: { ...tracks[1].winner, grid: 4 } });
  });

  it("keeps a grid place the calendar has, the pit lane's 0 included", () => {
    expect(withRaceWinner(tracks, 174, podium)[0]).toBe(tracks[0]);
    const pitLane = { ...tracks[0], winner: winner("Russell", 0) };
    expect(withRaceWinner([pitLane], 174, podium)[0]).toBe(pitLane);
  });

  it("touches no other race", () => {
    const out = withRaceWinner(tracks, 1388, podium);
    for (const i of [0, 1, 2]) expect(out[i]).toBe(tracks[i]);
  });

  it("changes nothing without a podium winner", () => {
    expect(withRaceWinner(tracks, 1388, undefined)).toBe(tracks);
  });
});
