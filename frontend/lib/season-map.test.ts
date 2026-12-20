import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getTeamDarkHexColor, getTeamHexColor } from "@/lib/constants/teams";
import type { Briefing, BriefingLine } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import {
  FOLLOW_UP,
  NEUTRAL_TRACK,
  askOffer,
  askPlaceholder,
  fitScale,
  headlineLines,
  laptopLayout,
  mapState,
  mapTracks,
  mapWords,
  medianScale,
  nearestIndex,
  parkedIndex,
  phoneLayout,
  phoneOrder,
  labelRadius,
  labelTop,
  lastExchange,
  namedTracks,
  placeOf,
  raceNamer,
  scrollLens,
  shortQuestion,
  shortRace,
  trackArea,
  trackAt,
  trackLine,
  trackQuestion,
  withRaceWinner,
  lensPlace,
  lensRadius,
  shortDate,
  springStep,
  ENTRANCE,
  lineAt,
  outward,
  startCell,
  tourAt,
  pingAt,
  ringAt,
  LENS,
  RACE_LINE,
  RINGS,
  TRACK_ROOM,
  contourRings,
  lensStack,
  engineerLine,
  lineKey,
  KEY_GROUNDS,
  lineParts,
  lineEndAt,
  openingLine,
  typedAt,
  winTimes,
  winsOf,
  type Box,
  type Cell,
  type LabelSize,
  type MapTrack,
} from "./season-map";

function race(id: number, round: number, name: string, circuit: string, winner?: [string, string, string]): RaceCalendarItem {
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
    winner: winner ? { surname: winner[0], forename: "", constructor_ref: winner[1], constructor_name: winner[2] } : null,
  };
}

const RACES = [
  race(176, 3, "Japanese Grand Prix", "Suzuka Circuit", ["Antonelli", "mercedes", "Mercedes"]),
  race(174, 1, "Australian Grand Prix", "Albert Park Grand Prix Circuit", ["Russell", "mercedes", "Mercedes"]),
  race(999, 2, "Nowhere Grand Prix", "Circuit Nowhere"),
  race(1388, 23, "Abu Dhabi Grand Prix", "Yas Marina Circuit"),
  race(195, 22, "Qatar Grand Prix", "Lusail International Circuit"),
];

const box = (w: number, h: number): Box => ({ cx: 0, cy: 0, w, h });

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
    expect(tracks[0].winner).toEqual({ surname: "Russell", team: "Mercedes", teamRef: "mercedes" });
    expect(tracks[0].color).not.toBe(NEUTRAL_TRACK);
    expect(tracks[3].winner).toBeNull();
    expect(tracks[3].color).toBe(NEUTRAL_TRACK);
    expect(tracks.every((t) => t.d.startsWith("M"))).toBe(true);
  });
});

describe("the answer's race names", () => {
  const at = (id: number, round: number, name: string, circuit: string, location: string, country: string) => ({
    ...race(id, round, name, circuit),
    circuit: { name: circuit, location, country, lat: null, lng: null },
  });
  // Part of the 2026 calendar, as the API gives it: three races in the USA, two in Spain
  const CALENDAR = [
    at(4, 4, "Miami Grand Prix", "Miami International Autodrome", "Miami", "USA"),
    at(7, 7, "Barcelona Grand Prix", "Circuit de Barcelona-Catalunya", "Barcelona", "Spain"),
    at(9, 9, "British Grand Prix", "Silverstone Circuit", "Silverstone", "UK"),
    at(10, 10, "Belgian Grand Prix", "Circuit de Spa-Francorchamps", "Spa", "Belgium"),
    at(14, 14, "Spanish Grand Prix", "Madring", "Madrid", "Spain"),
    at(16, 16, "Bahrain Grand Prix in Malaysia", "Sepang International Circuit", "Kuala Lumpur", "Malaysia"),
    at(18, 18, "United States Grand Prix", "Circuit of the Americas", "Austin", "USA"),
    at(19, 19, "Mexico City Grand Prix", "Autódromo Hermanos Rodríguez", "Mexico City", "Mexico"),
    at(20, 20, "Brazilian Grand Prix", "Autódromo José Carlos Pace", "São Paulo", "Brazil"),
    at(21, 21, "Las Vegas Grand Prix", "Las Vegas Strip Street Circuit", "Las Vegas", "USA"),
    at(23, 23, "Abu Dhabi Grand Prix", "Yas Marina Circuit", "Abu Dhabi", "UAE"),
  ];
  const tracks = mapTracks(CALENDAR);
  const names = (round: number) => tracks.find((t) => t.round === round)?.names ?? [];
  const index = (round: number) => tracks.findIndex((t) => t.round === round);
  const [brazil, vegas, abuDhabi] = [index(20), index(21), index(23)];

  it("names each race by its name, place, city, country and circuit, and the names fans use", () => {
    expect(names(20)).toEqual(
      expect.arrayContaining([
        "Brazilian Grand Prix", "Brazilian GP", "Brazil", "São Paulo", "Sao Paulo", "São Paulo Grand Prix",
        "Interlagos", "Autódromo José Carlos Pace", "Autodromo Jose Carlos Pace",
      ]),
    );
    expect(names(21)).toEqual(expect.arrayContaining(["Las Vegas Grand Prix", "Las Vegas GP", "Las Vegas", "Vegas"]));
    expect(names(18)).toEqual(expect.arrayContaining(["United States Grand Prix", "United States GP", "Austin", "COTA"]));
    expect(names(16)).toEqual(
      expect.arrayContaining(["Bahrain Grand Prix in Malaysia", "Bahrain Grand Prix", "Bahrain GP", "Sepang", "Malaysia"]),
    );
    expect(names(9)).toEqual(expect.arrayContaining(["British Grand Prix", "Silverstone", "Britain", "United Kingdom"]));
    expect(names(14)).toEqual(expect.arrayContaining(["Spanish Grand Prix", "Madrid", "Madring"]));
  });

  it("leaves out a nationality on its own, a country's letters and a name two races share", () => {
    for (const round of [9, 20]) expect(names(round)).not.toContain(round === 9 ? "British" : "Brazilian");
    for (const t of tracks) {
      for (const shared of ["USA", "United States", "Spain", "UK", "UAE"]) expect(t.names).not.toContain(shared);
    }
  });

  const namer = raceNamer(tracks);
  const named = (text: string) => namer(text).filter((s) => s.track != null).map((s) => [s.text, s.track]);

  it("finds the races an answer names, joining back to the same text", () => {
    const text = "Verstappen won in Las Vegas and the Abu Dhabi GP; Norris took the Brazilian Grand Prix in São Paulo.";
    expect(named(text)).toEqual([
      ["Las Vegas", vegas],
      ["Abu Dhabi GP", abuDhabi],
      ["Brazilian Grand Prix", brazil],
      ["São Paulo", brazil],
    ]);
    expect(namer(text).map((s) => s.text).join("")).toBe(text);
    expect(namedTracks(namer(text))).toEqual([vegas, abuDhabi, brazil]);
  });

  it("matches whole words, as written, the longest name first", () => {
    expect(named("The Dutch driver and the British fans")).toEqual([]);
    expect(named("Brazilian drivers in Spain")).toEqual([]);
    expect(named("monaco, las vegas")).toEqual([]);
    expect(named("Spa's long lap")).toEqual([["Spa", index(10)]]);
    expect(named("the Mexico City Grand Prix")).toEqual([["Mexico City Grand Prix", index(19)]]);
    expect(named("Red Bull won at Sao Paulo")).toEqual([["Sao Paulo", brazil]]);
    expect(named("the Las\nVegas GP")).toEqual([["Las\nVegas GP", vegas]]);
  });

  it("names nothing when there are no tracks", () => {
    expect(raceNamer([])("Las Vegas")).toEqual([{ text: "Las Vegas", track: null }]);
    expect(raceNamer([])("")).toEqual([]);
  });
});

describe("parkedIndex", () => {
  const tracks = mapTracks(RACES);
  it("parks after a race on that race, in race week on the next race's circuit, nowhere in the off-season", () => {
    expect(parkedIndex(tracks, { kind: "after", raceId: 1388 })).toBe(3);
    expect(
      parkedIndex(tracks, { kind: "week", season: 2026, circuit: "Lusail International Circuit", raceStart: "", phase: "countdown", stale: false }),
    ).toBe(2);
    expect(parkedIndex(tracks, { kind: "off", season: 2026 })).toBeNull();
    expect(parkedIndex(tracks, { kind: "after", raceId: 1 })).toBeNull();
  });
});

describe("fitScale", () => {
  it("fits the box's longer side, and a turned box by its turned extent", () => {
    expect(fitScale(box(200, 100), 0, 100, 100)).toBe(0.5);
    expect(fitScale(box(100, 100), 90, 50, 100)).toBeCloseTo(0.5);
    expect(fitScale(box(100, 100), 45, 100, 100)).toBeCloseTo(1 / Math.SQRT2);
    expect(fitScale(box(0, 0), 0, 100, 100)).toBe(0);
  });
});

describe("laptopLayout", () => {
  const boxes = Array.from({ length: 23 }, (_, i) => box(300 + (i % 5) * 40, 200 + (i % 3) * 60));
  // A label as the page measures it: the round, the race (the widest line) and the winner, 67px tall
  const labelOf = (i: number): LabelSize => ({
    lines: [
      { half: 36, top: 0, bottom: 19.5 },
      { half: 70 + (i % 4) * 16, top: 19.5, bottom: 44.7 },
      { half: 60 + (i % 3) * 12, top: 44.7, bottom: 67.2 },
    ],
    h: 67.2,
  });
  const labels = boxes.map((_, i) => labelOf(i));
  // The 2026 calendar's outlines as the page measures them (getBBox, width and height, round order): its long flat
  // tracks are what made 9 and 10 columns win at 1910x950 (round 2)
  const OUTLINES: [number, number][] = [
    [385, 470], [430.1, 400.3], [470, 258], [430, 155.9], [152.3, 469.8], [357.9, 470.7], [385.7, 470.5], [430, 438.5],
    [285.6, 470.1], [291.7, 469.8], [418, 469.9], [470.3, 405.8], [271.3, 469], [470, 284.5], [430, 475.2], [420, 344.1],
    [470, 303.9], [430, 422.4], [470, 351.9], [304.2, 470.2], [430, 265.6], [430.1, 306.7], [224.6, 469.9],
  ];
  const calendar = OUTLINES.map(([w, h]) => box(w, h));
  // After a race the parked race (the last) shows the podium: five lines, 109px tall
  const podium: LabelSize = {
    lines: [
      { half: 48, top: 0, bottom: 20 },
      { half: 61, top: 20, bottom: 45 },
      ...[49, 68, 88].map((top) => ({ half: 52.6, top, bottom: top + 20 })),
    ],
    h: 109,
  };
  const calendarLabels = calendar.map((_, i) => (i === calendar.length - 1 ? podium : labelOf(i)));
  // Tall narrow tracks in the full rows and wide flat ones in the short last row, the parked last with the podium: the
  // last row then runs out to the right margin as a full row does (round 2's second review)
  const flat = Array.from({ length: 23 }, (_, i) => (i < 16 ? box(150, 470) : box(470, 150)));
  const flatLabels = flat.map((_, i) => (i === flat.length - 1 ? podium : labelOf(i)));
  const sets = {
    "the stand-in tracks": [boxes, labels],
    "the 2026 calendar": [calendar, calendarLabels],
    "wide flat tracks in the last row": [flat, flatLabels],
  } as const;
  /**
   * A laptop window: the map under a 72px top bar; the headline's column (its two-line room, its line and the page's
   * foot) and the ask box beside it, as the page lays them out from 1100px.
   */
  const at = (w: number, h: number, set: readonly [Box[], LabelSize[]] = [boxes, labels]) => {
    const height = h - 72;
    const ask = Math.min(540, Math.max(440, w - 740));
    const font = Math.min(108, Math.max(52, w * 0.07));
    // The page's foot, then the headline's room (two lines and its descenders: 2.01em), the 10px gap and its line
    const pb = Math.min(40, Math.max(20, w * 0.03));
    const head = 2.01 * font + 36 + pb;
    const below = [
      { left: 40, right: w - 40 - 48 - ask, top: height - head },
      { left: w - 40 - ask, right: w - 40, top: height - 169 - pb },
    ];
    const [tracks, own] = set;
    return { w, height, below, labels: own, layout: laptopLayout(tracks, w, height, 16, 0, { labels: own, below }) };
  };
  const rowsOf = (cells: Cell[]) => [...new Set(cells.map((c) => Math.round(c.y)))].sort((a, b) => a - b);
  const M = LENS.magnify;

  it("makes an 8 by 3 grid at 1440, each track inside 74% of its column and 60% of the rows' pitch", () => {
    const { layout } = at(1440, 900);
    const rows = rowsOf(layout.cells);
    expect(rows).toHaveLength(3);
    expect(layout.cells.filter((c) => Math.round(c.y) === rows[2])).toHaveLength(7);
    // The columns' width: the step between two neighbours in a full row
    const cw = layout.cells[1].x - layout.cells[0].x;
    const [a, b, c] = [layout.cells[0].y, layout.cells[8].y, layout.cells[16].y];
    const pitch = b - a;
    expect(c - b).toBeCloseTo(pitch, 6);
    for (const [i, c] of layout.cells.entries()) {
      const b = boxes[i];
      const a = Math.abs((c.rot * Math.PI) / 180);
      const w = (b.w * Math.cos(a) + b.h * Math.sin(a)) * c.s;
      const h = (b.w * Math.sin(a) + b.h * Math.cos(a)) * c.s;
      expect(w).toBeLessThanOrEqual(cw * TRACK_ROOM.w + 0.01);
      expect(h).toBeLessThanOrEqual(pitch * TRACK_ROOM.h + 0.01);
      expect(c.hw).toBeCloseTo(w / 2, 5);
      expect(c.hh).toBeCloseTo(h / 2, 5);
      expect(Math.abs(c.rot)).toBeLessThanOrEqual(8);
    }
  });

  it("lays the season on fixed columns in round order, each track centred in its column, the short last row centred (round 5)", () => {
    // Critic 4 (S4): justified rows made the columns zigzag, 138 to 202px apart centre to centre
    for (const [name, set] of Object.entries(sets)) {
      for (const [w, h] of [
        [1440, 900],
        [1910, 950],
        [1280, 720],
      ] as const) {
        const cells = at(w, h, set).layout.cells;
        const ys = [...new Set(cells.map((c) => c.y))].sort((p, q) => p - q);
        const rows = ys.map((y) => cells.filter((c) => c.y === y));
        // Round order runs along each row, then down
        expect(rows.flat(), `${name} at ${w}x${h}`).toEqual(cells);
        const cols = rows[0].length;
        const cw = rows[0][1].x - rows[0][0].x;
        rows.forEach((row, r) => {
          // A short row sits half a column in for each track it's short of a full one
          const off = ((cols - row.length) * cw) / 2;
          row.forEach((c, j) => expect(c.x, `${name} at ${w}x${h}, row ${r}`).toBeCloseTo(rows[0][0].x + off + j * cw, 6));
        });
        // The columns span the window evenly, at least the band's 40px in from each side, and not much more (under
        // 43px at these windows)
        const g = rows[0][0].x - cw / 2;
        expect(w - (rows[0][cols - 1].x + cw / 2)).toBeCloseTo(g, 6);
        expect(g).toBeGreaterThanOrEqual(40);
        expect(g).toBeLessThan(60);
      }
    }
  });

  it("sizes every track to one visual size: the same diagonal, or as big as its room lets it be (round 5)", () => {
    // Critic 4 (S4): fitted to its cell, a flat track came out about twice a tall thin one's size
    for (const [w, h] of windows) {
      const cells = at(w, h, [calendar, calendarLabels]).layout.cells;
      const ys = [...new Set(cells.map((c) => c.y))].sort((p, q) => p - q);
      const pitch = ys[1] - ys[0];
      const cw = cells[1].x - cells[0].x;
      const diagonal = cells.map((c) => Math.hypot(2 * c.hw, 2 * c.hh));
      const size = Math.max(...diagonal);
      // Half the tracks or more take the one size, and the rest fill their room's height or width
      expect(diagonal.filter((d) => d > size - 0.01).length, `${w}x${h}`).toBeGreaterThanOrEqual(Math.ceil(cells.length / 2));
      cells.forEach((c, k) => {
        if (diagonal[k] > size - 0.01) return;
        const filled = Math.max((2 * c.hh) / (pitch * TRACK_ROOM.h), (2 * c.hw) / (cw * TRACK_ROOM.w));
        expect(filled, `${w}x${h}, round ${k + 1}`).toBeGreaterThan(0.99);
      });
      // So no track is half again another's size
      expect(size / Math.min(...diagonal), `${w}x${h}`).toBeLessThan(1.5);
    }
  });

  it("rings every track with four contour rings fading outward, three where four would crowd (round 5)", () => {
    // Critic 4 (L8): six or seven full-strength rings round 47 to 54px tracks turned them into fuzz at 1280x720
    const four = contourRings(0.3);
    four.forEach((r, i) => expect(r.w).toBeCloseTo(RINGS.widths[i], 9));
    expect(four.map((r) => r.ink)).toEqual([0.4, 0.6, 0.8, 1]);
    // Three leave out the widest and fade the same way, from 40% outside to full by the line
    const three = contourRings(0.15);
    three.forEach((r, i) => expect(r.w).toBeCloseTo([14.5, 9.5, 5][i], 9));
    expect(three.map((r) => r.ink)).toEqual([0.4, 0.7, 1]);
    // The cut: at the median scale 0.18, four rings' lines sit 3px apart on average
    expect(contourRings(0.181)).toHaveLength(4);
    expect(contourRings(0.179)).toHaveLength(3);
    for (const [w, h] of windows) {
      const s = medianScale(at(w, h, [calendar, calendarLabels]).layout.cells);
      expect(contourRings(s), `${w}x${h}`).toHaveLength(w >= 1440 ? 4 : 3);
      // Every window sits clear of the cut, so a state's words or their arriving can't flip it mid-visit (the median
      // scale moves under 5% between the three states at one window); 72px tall tracks at 1280x800 sat on the first
      // cut, and with the clear lens's bigger tracks they sat 4% under the second (0.168)
      expect(Math.abs(s / 0.18 - 1), `${w}x${h}`).toBeGreaterThan(0.05);
    }
    // Phones' tracks are far bigger than the cut, so they always have four
    for (const pw of [320, 390, 430]) expect(contourRings(medianScale(phoneLayout(calendar, pw).cells)), `phone ${pw}`).toHaveLength(4);
  });

  it("stacks each track and its label in the lens: centred, 8px apart, the label under it or over it on the last row", () => {
    // A track 100px tall (hh 50) and a label 67px tall: the pair is M x 100 + 8 + 67 tall (M the zoom), centred
    const under = lensStack(50, 67, true);
    expect(under.dy).toBeCloseTo(75 / (2 * M), 9);
    const trackBottom = M * (50 - under.dy);
    expect(under.top - trackBottom).toBeCloseTo(8, 9);
    expect(-M * (50 + under.dy)).toBeCloseTo(-(under.top + 67), 9);
    const over = lensStack(50, 67, false);
    expect(over.dy).toBeCloseTo(-under.dy, 9);
    expect(M * (-50 - over.dy) - (over.top + 67)).toBeCloseTo(8, 9);
    expect(M * (50 - over.dy)).toBeCloseTo(-over.top, 9);
    const { layout } = at(1440, 900);
    const last = Math.max(...layout.cells.map((c) => c.y));
    layout.cells.forEach((c, k) => expect((layout.stacks?.[k].dy ?? 0) > 0).toBe(c.y < last - 1));
  });

  // The critic's laptop windows (his own first): the bar the craft pass is judged at
  const windows: [number, number][] = [
    [1910, 950],
    [1728, 1117],
    [1512, 982],
    [1470, 956],
    [1440, 900],
    [1280, 800],
    [1280, 720],
  ];

  // And big screens, where the lens meets its 190px cap before it holds the biggest tracks (round 2's review)
  const big: [number, number][] = [
    [2560, 1440],
    [1920, 1200],
    [2560, 1600],
  ];

  // Each window with each set of tracks
  const cases = Object.keys(sets).flatMap((name) => [...windows, ...big].map(([w, h]) => [name, w, h] as const));

  it.each(cases)("never puts the label on its track, and holds both inside the lens: %s at %ix%i", (name, w, h) => {
    const { layout, below, labels: own } = at(w, h, sets[name as keyof typeof sets]);
    const r = layout.r;
    layout.cells.forEach((c, k) => {
      const { dy, top } = layout.stacks?.[k] ?? { dy: 0, top: 0 };
      const label = own[k];
      // The track's box and the label, from the lens's centre on the track
      const [tTop, tBottom] = [M * (-c.hh - dy), M * (c.hh - dy)];
      if (dy > 0) expect(top - tBottom).toBeGreaterThanOrEqual(LENS.gap - 1e-6);
      else expect(tTop - (top + label.h)).toBeGreaterThanOrEqual(LENS.gap - 1e-6);
      // Where the lens is drawn: slid in from the window's sides, never up or down off its track
      const aim = { x: c.x, y: c.y + dy };
      const spot = lensPlace(aim, r + LENS.rim + LENS.clear, r, w, below, r + LENS.rim + LENS.side);
      expect(spot.y).toBeCloseTo(aim.y, 6);
      // Even slid in, the whole track is inside the lens, and every line of the label
      const ox = M * (c.x - spot.x);
      for (const sx of [-1, 1]) {
        for (const ty of [tTop, tBottom]) expect(Math.hypot(ox + sx * M * c.hw, ty)).toBeLessThanOrEqual(r - LENS.pad + 1e-6);
      }
      // A long race name may shrink a little to fit, never below LENS.minFit; the rest stay as set
      const fit = layout.stacks?.[k].fit ?? 1;
      expect(fit).toBeGreaterThanOrEqual(LENS.minFit);
      expect(fit).toBeLessThanOrEqual(1);
      label.lines.forEach((l, i) => {
        const far = Math.max(Math.abs(top + l.top), Math.abs(top + l.bottom));
        const half = i === RACE_LINE ? 3 + (l.half - 3) * fit : l.half;
        expect(Math.hypot(half, far)).toBeLessThanOrEqual(r - LENS.air + 1e-6);
      });
    });
    // Most names keep their size: only the longest shrink
    expect(layout.stacks?.filter((x) => x.fit < 1).length ?? 0).toBeLessThan(layout.cells.length / 2);
  });

  it.each(cases)("never leaves the last row short: %s at %ix%i (10, 10 and 3 left a hole over the ask box)", (name, w, h) => {
    const { layout } = at(w, h, sets[name as keyof typeof sets]);
    const counts = rowsOf(layout.cells).map((y) => layout.cells.filter((c) => Math.round(c.y) === y).length);
    // The fewest columns that hold the tracks in that many rows: the last row is short by less than one a row
    expect(counts.at(-1)).toBeGreaterThan(Math.max(...counts) - counts.length);
  });

  it("sizes one lens by its tracks and labels, smaller on a short laptop than on a wide one", () => {
    const wide = at(1910, 950).layout;
    const short = at(1280, 720).layout;
    expect(short.r).toBeLessThan(wide.r);
    // Never the old 300px lens round a 74px track (the critic's round 2): about twice the tallest stack
    for (const l of [wide, short]) {
      const tallest = Math.max(...l.cells.map((c) => 2 * c.hh));
      expect(2 * l.r).toBeLessThan(2.6 * (M * tallest + LENS.gap + 67.2));
    }
    // And the tracks stay a fair size on the short laptop
    expect(medianScale(short.cells)).toBeGreaterThan(medianScale(wide.cells) * 0.5);
  });

  it("without labels or words under it, still keeps the lens's air from the field's foot", () => {
    const l = laptopLayout(boxes, 1440, 828, 16, 264);
    const floor = 828 - 264;
    l.cells.forEach((c, k) => {
      const y = c.y + (l.stacks?.[k].dy ?? 0);
      expect(y + l.r + LENS.rim + LENS.clear).toBeLessThanOrEqual(floor + 1e-6);
    });
  });
});

describe("the tracks' area and the track under the mouse", () => {
  const cells = [
    { x: 100, y: 100, rot: 0, s: 1, hw: 40, hh: 30 },
    { x: 300, y: 100, rot: 0, s: 1, hw: 50, hh: 20 },
  ];

  it("bounds every track's box, with a margin", () => {
    expect(trackArea(cells, 10)).toEqual({ left: 50, top: 60, right: 360, bottom: 140 });
  });

  it("finds a track only over its own box (and the margin), so the cursor is a pointer there and nowhere else", () => {
    expect(trackAt(cells, 100, 100, 8)).toBe(0);
    expect(trackAt(cells, 345, 115, 8)).toBe(1);
    expect(trackAt(cells, 200, 100, 8)).toBeNull();
    expect(trackAt(cells, 100, 140, 8)).toBeNull();
  });
});

describe("the label in the lens", () => {
  it("shortens a Grand Prix to GP, so the race's name fits the lens", () => {
    expect(shortRace("United States Grand Prix")).toBe("United States GP");
    expect(shortRace("Bahrain Grand Prix in Malaysia")).toBe("Bahrain GP in Malaysia");
    expect(shortRace("Sprint")).toBe("Sprint");
  });

  it("sits under the track inside the lens, or above it when the words or the ask box are below", () => {
    // r 100, a label 60 tall: min(36, 84 - 60) = 24 under the centre
    expect(labelTop(500, 100, 60, Infinity)).toBe(524);
    // 524 + 60 passes 570: mirrored above the centre, still inside the lens
    expect(labelTop(500, 100, 60, 570)).toBe(500 - 24 - 60);
  });

  it("grows the lens until every line of its label fits inside it, never past the most it may be", () => {
    // Three lines 20px tall, the widest 180px: too wide for a 100px lens at its height
    const lines = [
      { half: 40, top: 0, bottom: 20 },
      { half: 90, top: 20, bottom: 40 },
      { half: 60, top: 40, bottom: 60 },
    ];
    const r = labelRadius(lines, 60, 100, 200);
    expect(r).toBeGreaterThan(100);
    const dy = Math.min(r * 0.36, r * 0.84 - 60);
    for (const l of lines) {
      const far = Math.max(Math.abs(dy + l.top), Math.abs(dy + l.bottom));
      expect(l.half ** 2 + far ** 2).toBeLessThanOrEqual(r ** 2);
    }
    // Mirrored over the track, the first line is the farthest from the centre: the lens fits that placement too
    const up = labelRadius(lines, 60, 100, 200, true);
    const dyUp = Math.min(up * 0.36, up * 0.84 - 60);
    for (const l of lines) {
      const far = Math.max(Math.abs(-dyUp - 60 + l.top), Math.abs(-dyUp - 60 + l.bottom));
      expect(l.half ** 2 + far ** 2).toBeLessThanOrEqual(up ** 2);
    }
    // A short label keeps the lens as it is; one that can't fit stops at the most
    expect(labelRadius([{ half: 20, top: 0, bottom: 20 }], 20, 100, 200)).toBe(100);
    expect(labelRadius([{ half: 400, top: 0, bottom: 20 }], 20, 100, 200)).toBe(200);
  });

  it("turns the label over the centre when the lens was slid up off its track", () => {
    expect(labelTop(500, 100, 60, Infinity, true)).toBe(500 - 24 - 60);
  });

  it("makes one lens for every label of a state, under or over the centre, within the room it has", () => {
    const short = { lines: [{ half: 30, top: 0, bottom: 20 }], h: 20 };
    const wide = {
      lines: [
        { half: 40, top: 0, bottom: 20 },
        { half: 90, top: 20, bottom: 45 },
        { half: 85, top: 45, bottom: 67 },
      ],
      h: 67,
    };
    const r = lensRadius([short, wide], 90, 300);
    // The widest label decides, in both its places
    expect(r).toBe(Math.max(labelRadius(wide.lines, wide.h, 90, 300), labelRadius(wide.lines, wide.h, 90, 300, true)));
    expect(r).toBeGreaterThan(90);
    // Labels that all fit keep the grid's size; the room it has wins over both
    expect(lensRadius([short], 90, 300)).toBe(90);
    expect(lensRadius([short, wide], 90, 110)).toBe(110);
    expect(lensRadius([short], 90, 80)).toBe(80);
  });

  it("keeps its air from the map's top and sides and from what sits under it, measured round the circle", () => {
    const clear = 130;
    // In the open it sits on its track
    expect(lensPlace({ x: 500, y: 300 }, clear, 100, 1440, [])).toEqual({ x: 500, y: 300, flip: false });
    // The top row: slid down, label under the centre as ever
    expect(lensPlace({ x: 60, y: 90 }, clear, 100, 1440, [])).toEqual({ x: 130, y: 130, flip: false });
    // The last column: slid in
    expect(lensPlace({ x: 1420, y: 300 }, clear, 100, 1440, []).x).toBe(1310);
    // The headline right under it: slid up, its label turned over the centre, off the track below
    const head = { left: 40, right: 800, top: 560 };
    expect(lensPlace({ x: 400, y: 480 }, clear, 100, 1440, [head])).toEqual({ x: 400, y: 430, flip: true });
    // A small slide keeps the label where it was
    expect(lensPlace({ x: 400, y: 440 }, clear, 100, 1440, [head]).flip).toBe(false);
    // Off to the side of the headline by 80px, the circle clears its corner lower down
    const side = lensPlace({ x: 880, y: 480 }, clear, 100, 1440, [head]);
    expect(side.y).toBeCloseTo(560 - Math.sqrt(clear ** 2 - 80 ** 2), 5);
    // Far to the side, nothing under it counts
    expect(lensPlace({ x: 1100, y: 480 }, clear, 100, 1440, [head]).y).toBe(480);
    // No room: the top wins
    expect(lensPlace({ x: 400, y: 200 }, clear, 100, 1440, [{ left: 0, right: 1440, top: 200 }]).y).toBe(130);
  });

  it("moves the lens on a spring that lands without overshoot, the same whatever the frame rate", () => {
    let [x, v] = [0, 0];
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      [x, v] = springStep(x, v, 600, 12, 1 / 60);
      seen.push(x);
    }
    // It starts gently, never passes the target and nearly lands within a second
    expect(seen[0]).toBeLessThan(12);
    expect(Math.max(...seen)).toBeLessThanOrEqual(600);
    expect(seen.every((s, i) => i === 0 || s >= seen[i - 1])).toBe(true);
    expect(600 - x).toBeLessThan(1);
    // Two half steps make one whole step
    const [a, va] = springStep(...springStep(100, 50, 0, 12, 0.01), 0, 12, 0.01);
    const [b, vb] = springStep(100, 50, 0, 12, 0.02);
    expect(a).toBeCloseTo(b, 9);
    expect(va).toBeCloseTo(vb, 9);
  });
});

describe("the entrance", () => {
  it("draws the tracks in their places' order, then ripples each one's rings out from its line, innermost first", () => {
    expect([lineAt(0), lineAt(1), lineAt(22)]).toEqual([0, 25, 550]);
    // A 23-race season is drawn as the engineer's line starts
    expect(lineAt(22) + ENTRANCE.draw).toBeLessThanOrEqual(ENTRANCE.typeAt);
    // A track's rings come once its line is well on its way, one after another outward, and the ping with the widest
    expect([0, 1, 2, 3, 4].map((j) => ringAt(0, j))).toEqual([450, 500, 550, 600, 650]);
    expect(ringAt(2, 0) - lineAt(2)).toBe(ENTRANCE.ringLead);
    expect(pingAt(0, 5)).toBe(ringAt(0, 4));
    expect(pingAt(3, 1)).toBe(ringAt(3, 0));
  });

  it("opens the lens first, on the parked race, else the last race run, and on a phone where the column starts", () => {
    // Off-season on a laptop: the last race with a winner, wherever the map's order put it
    const won = { surname: "Antonelli", team: "Mercedes", teamRef: "mercedes" };
    const ran: Pick<MapTrack, "winner">[] = [{ winner: won }, { winner: won }, { winner: won }, { winner: null }];
    expect(startCell([0, 1, 2, 3], ran, null, false)).toBe(2);
    expect(startCell([3, 2, 0, 1], ran, null, false)).toBe(1);
    // Race week or after a race: the parked race, on a laptop and a phone alike
    expect(startCell([3, 2, 0, 1], ran, 0, false)).toBe(2);
    expect(startCell([3, 2, 0, 1], ran, 0, true)).toBe(2);
    // On a phone with nothing parked: the column's first, where the scroll starts
    expect(startCell([3, 2, 0, 1], ran, null, true)).toBe(0);
    // A season with no race run yet still opens somewhere
    expect(startCell([0, 1], [{ winner: null }, { winner: null }], null, false)).toBe(0);
    expect(startCell([], [], null, false)).toBe(0);
  });

  it("draws outward from the lens's track: the nearest first, ties in the map's order", () => {
    const cells = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 },
      { x: 300, y: 0 },
    ];
    expect(outward(cells, 0)).toEqual([0, 1, 2, 3]);
    expect(outward(cells, 3)).toEqual([3, 2, 1, 0]);
    // From the second: itself, then its two neighbours (the earlier one first), then the far one
    expect(outward(cells, 1)).toEqual([1, 0, 2, 3]);
    // Every cell gets a place, once
    const ranks = outward(cells, 2);
    expect([...ranks].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect(ranks[2]).toBe(0);
    // A cell out of range keeps the map's order
    expect(outward(cells, 9)).toEqual([0, 1, 2, 3]);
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

describe("nearestIndex and medianScale", () => {
  it("finds the nearest track and the middle scale", () => {
    const cells = [
      { x: 0, y: 0, rot: 0, s: 0.2 },
      { x: 100, y: 0, rot: 0, s: 0.5 },
      { x: 0, y: 100, rot: 0, s: 0.3 },
    ];
    expect(nearestIndex(cells, 90, 10)).toBe(1);
    expect(medianScale(cells)).toBe(0.3);
    expect(medianScale([])).toBe(0.3);
  });
});

describe("the words", () => {
  const [aus, , qatar] = mapTracks(RACES);

  it("asks how the winner won, or about the race ahead", () => {
    expect(trackQuestion(aus)).toBe("How did Russell win the 2026 Australian GP?");
    expect(trackQuestion(qatar)).toBe("What should I know before the 2026 Qatar GP?");
    // The race as the lens names it, so the question fits the field's line on a laptop (critic 5's #16)
    for (const t of mapTracks(RACES)) expect(trackQuestion(t)).toMatch(/^(How did \S+ win|What should I know before) the \d{4} .+ GP( in .+)?\?$/);
  });

  it("shortens a track's question for a phone's field, and leaves every other offer as it is", () => {
    expect(shortQuestion(trackQuestion(aus))).toBe("How did Russell win the Australian GP?");
    expect(shortQuestion(trackQuestion(qatar))).toBe("What should I know before the Qatar GP?");
    expect(shortQuestion("How did Verstappen win the 2026 Abu Dhabi GP?")).toBe("How did Verstappen win the Abu Dhabi GP?");
    expect(shortQuestion("What should I know before the 2026 Bahrain GP in Malaysia?")).toBe(
      "What should I know before the Bahrain GP in Malaysia?",
    );
    // The off-season's title question, the follow-up, the plain words and a question the page didn't write
    for (const text of [
      "How did Antonelli win the 2026 title?",
      FOLLOW_UP,
      "Ask anything about Formula 1",
      "Who won the 2026 Abu Dhabi Grand Prix?",
    ]) {
      expect(shortQuestion(text)).toBe(text);
    }
    // Every race on the saved calendar, run or to come
    for (const t of mapTracks(RACES)) expect(shortQuestion(trackQuestion(t))).not.toMatch(/\d{4}|Grand Prix/);
  });

  it("names the winner and team, or the day before the race", () => {
    expect(trackLine(aus)).toBe("Russell, Mercedes");
    expect(trackLine({ winner: null, day: "2026-11-29" })).toBe("Coming up, 29 Nov");
    expect(trackLine({ winner: null, day: "2026-12-06" })).toBe("Coming up, 6 Dec");
    expect(trackLine({ winner: null, day: null })).toBe("Coming up");
  });

  it("writes a day without a leading zero, as the page's other days are", () => {
    expect(shortDate("2026-12-06")).toBe("6 Dec");
    expect(shortDate("2026-11-29")).toBe("29 Nov");
    expect(shortDate("2026-03-10")).toBe("10 Mar");
    expect(shortDate("not a day")).toBe("—");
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

  const briefing = (picture: Briefing["picture"], title = "Verstappen wins in Abu Dhabi") => ({
    title,
    eyebrow: "",
    picture,
  });
  const abuDhabi: MapTrack = { ...mapTracks(RACES)[3] };

  it("says the off-season, race week and after-race headlines", () => {
    const off = mapWords({
      state: { kind: "off", season: 2026 },
      briefing: briefing({ kind: "title_fight", title: "", season: 2026, afterRound: 23, drivers: [] }),
      season: 2026,
      parked: null,
    });
    expect(off.headline).toBe("The 2026 season, track by track.");

    const sessions = {
      kind: "sessions" as const,
      title: "",
      circuit: "Yas Marina Circuit",
      raceStart: "2026-12-06T13:00:00Z",
      raceStartText: "Sun 6 Dec, 5:00 am PST",
      sessions: [],
    };
    const week = mapWords({
      state: { kind: "week", season: 2026, circuit: "Yas Marina Circuit", raceStart: sessions.raceStart, phase: "countdown", stale: false },
      briefing: briefing(sessions, "Abu Dhabi Grand Prix"),
      season: 2026,
      parked: abuDhabi,
    });
    expect(week.headline).toBe("Abu Dhabi, this Sunday.");

    const soon = mapWords({
      state: { kind: "week", season: 2026, circuit: "Yas Marina Circuit", raceStart: sessions.raceStart, phase: "results_soon", stale: false },
      briefing: briefing(sessions, "Abu Dhabi Grand Prix"),
      season: 2026,
      parked: abuDhabi,
    });
    expect(soon.headline).toBe("Abu Dhabi: the result is coming in.");

    // Past the briefing's validUntil with no fresh one, the page stops saying the race is on
    const gone = mapWords({
      state: { kind: "week", season: 2026, circuit: "Yas Marina Circuit", raceStart: sessions.raceStart, phase: "under_way", stale: true },
      briefing: briefing(sessions, "Abu Dhabi Grand Prix"),
      season: 2026,
      parked: abuDhabi,
    });
    expect(gone.headline).toBe("Abu Dhabi: checking for the latest.");

    const slot = { code: "VER", driverRef: "max_verstappen", name: "Max Verstappen", team: "Red Bull", teamId: "red_bull", headshotUrl: null };
    const after = mapWords({
      state: { kind: "after", raceId: 1388 },
      briefing: briefing({ kind: "podium", title: "", raceId: 1388, podium: [{ ...slot, position: 1, grid: 4 }] }),
      season: 2026,
      parked: abuDhabi,
    });
    expect(after.headline).toBe("Verstappen wins in Abu Dhabi.");

    // No winner's grid place anywhere (his Dec 13 answer 6): the headline is all that's left
    const fromPole = mapWords({
      state: { kind: "after", raceId: 1388 },
      briefing: briefing({ kind: "podium", title: "", raceId: 1388, podium: [{ ...slot, position: 1, grid: 1 }] }),
      season: 2026,
      parked: { ...abuDhabi, round: 21 },
    });
    expect(fromPole).toEqual({ headline: after.headline });
  });

  it("offers the parked race's own question in race week and after a race, and the briefing's first in the off-season", () => {
    const chips = ["Who won the 2026 Abu Dhabi Grand Prix?", "Who scored points?"];
    const won = { ...abuDhabi, winner: { surname: "Verstappen", team: "Red Bull", teamRef: "red_bull" } };
    expect(askPlaceholder({ kind: "after", raceId: 1388 }, won, chips)).toBe(
      "How did Verstappen win the 2026 Abu Dhabi GP?",
    );
    const week = { kind: "week" as const, season: 2026, circuit: "Yas Marina Circuit", raceStart: "2026-12-06T13:00:00Z", phase: "countdown" as const, stale: false };
    expect(askPlaceholder(week, abuDhabi, ["When does the race start?"])).toBe(
      "What should I know before the 2026 Abu Dhabi GP?",
    );
    expect(askPlaceholder({ kind: "off", season: 2026 }, null, ["How did Antonelli win the 2026 title?"])).toBe(
      "How did Antonelli win the 2026 title?",
    );
    // No parked race and no question from the briefing: still something to ask
    expect(askPlaceholder(week, null, [])).toBe("Ask anything about Formula 1");
  });

  it("offers the pointed track's question, a follow-up after an answer, else the box's own (B8)", () => {
    const idle = { text: "How did Antonelli win the 2026 title?", askable: true };
    expect(askOffer(aus, null, idle)).toEqual({ text: trackQuestion(aus), askable: true });
    expect(askOffer(null, "Who won?", idle)).toEqual({ text: FOLLOW_UP, askable: false });
    // A phone's tap still holds the track whose question was just answered: not the same question again
    expect(askOffer(aus, trackQuestion(aus), idle)).toEqual({ text: FOLLOW_UP, askable: false });
    // A race name in the answer points at another track: its question
    expect(askOffer(qatar, trackQuestion(aus), idle)).toEqual({ text: trackQuestion(qatar), askable: true });
    expect(askOffer(null, null, idle)).toBe(idle);
  });
});

describe("headlineLines", () => {
  it("splits every headline the page can show where its longer line is shortest (the craft pass, round 5)", () => {
    expect(headlineLines("The 2026 season, track by track.")).toEqual(["The 2026 season,", "track by track."]);
    expect(headlineLines("Abu Dhabi, this Sunday.")).toEqual(["Abu Dhabi,", "this Sunday."]);
    expect(headlineLines("The Netherlands, this Saturday.")).toEqual(["The Netherlands,", "this Saturday."]);
    expect(headlineLines("Abu Dhabi: the race is on.")).toEqual(["Abu Dhabi:", "the race is on."]);
    expect(headlineLines("Verstappen wins in Abu Dhabi.")).toEqual(["Verstappen wins", "in Abu Dhabi."]);
    expect(headlineLines("Antonelli wins in Lusail.")).toEqual(["Antonelli wins", "in Lusail."]);
  });

  it("never ends the first line on a short lowercase word, so a long second half still balances", () => {
    // After the colon the second line would be 24 characters, against 21 here
    expect(headlineLines("Abu Dhabi: the result is coming in.")).toEqual(["Abu Dhabi: the result", "is coming in."]);
    expect(headlineLines("Abu Dhabi: checking for the latest.")).toEqual(["Abu Dhabi: checking", "for the latest."]);
    // "Qatar, this" over "Sunday." would be a character shorter, and read as two thoughts
    expect(headlineLines("Qatar, this Sunday.")).toEqual(["Qatar,", "this Sunday."]);
    expect(headlineLines("Miami, this Saturday.")).toEqual(["Miami,", "this Saturday."]);
  });

  it("never breaks where a no-break space ties two words together", () => {
    // With plain spaces this one splits inside the name: "Verstappen wins at the Abu" over "Dhabi Grand Prix."
    expect(headlineLines("Verstappen wins at the Abu\u00a0Dhabi Grand\u00a0Prix.")).toEqual([
      "Verstappen wins",
      "at the Abu\u00a0Dhabi Grand\u00a0Prix.",
    ]);
  });

  it("gives a tie to the break after a comma, and keeps one word on one line", () => {
    expect(headlineLines("Monaco, this Sunday.")).toEqual(["Monaco,", "this Sunday."]);
    expect(headlineLines("Checking.")).toEqual(["Checking."]);
    expect(headlineLines("  Abu Dhabi,   this week. ")).toEqual(["Abu Dhabi,", "this week."]);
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
  it("names the race's winner from the podium when the calendar doesn't yet", () => {
    const tracks = mapTracks(RACES);
    const out = withRaceWinner(tracks, 1388, { name: "Max Verstappen", team: "Red Bull", teamId: "red_bull" });
    expect(out[3].winner).toEqual({ surname: "Verstappen", team: "Red Bull", teamRef: "red_bull" });
    expect(out[3].color).not.toBe(NEUTRAL_TRACK);
    // A race the calendar already names keeps its own
    expect(withRaceWinner(tracks, 174, { name: "X Y", team: "T", teamId: "haas" })[0].winner?.surname).toBe("Russell");
    expect(withRaceWinner(tracks, 1388, undefined)).toBe(tracks);
  });
});

const FIXTURES = join(process.cwd(), "e2e/fixtures/api");
const fixture = <T,>(file: string): T => JSON.parse(readFileSync(join(FIXTURES, file), "utf8")) as T;
const BRIEFINGS = [
  "after-race-abu-dhabi",
  "after-race-las-vegas",
  "after-race-qatar",
  "off-season-2026",
  "off-season-2027-calendar-in",
  "race-week-abu-dhabi",
  "race-week-australia-2027",
  "race-week-qatar",
  "results-soon-las-vegas",
];
const calendar = (file: string) => fixture<RaceCalendarItem[]>(file);

const aLine = (call: string, drivers: BriefingLine["drivers"] = [], tag = "TITLE"): BriefingLine =>
  ({ tag, call, detail: "", drivers, icon: null, teamId: null }) as BriefingLine;

describe("openingLine", () => {
  it("is the TITLE or CHAMPION line of each of the nine briefings", () => {
    for (const name of BRIEFINGS) {
      const b = fixture<Briefing>(`briefing/${name}.json`);
      const line = openingLine(b.lines);
      expect(line, name).not.toBeNull();
      expect(["TITLE", "CHAMPION"], name).toContain(line!.tag);
      expect(line).toBe(b.lines.find((l) => l.tag !== "RACE WEEK"));
    }
  });

  it("is null for no lines, or a lone RACE WEEK line (it repeats the headline)", () => {
    expect(openingLine([])).toBeNull();
    expect(openingLine([aLine("Abu Dhabi, this Sunday.", [], "RACE WEEK")])).toBeNull();
  });

  it("skips a leading RACE WEEK line", () => {
    const title = aLine("Antonelli is champion: 111 points clear.");
    expect(openingLine([aLine("x", [], "RACE WEEK"), title])).toBe(title);
  });
});

describe("winsOf", () => {
  const rows: [number, string, string, string?][] = [
    [1, "Russell", "mercedes"],
    [2, "Antonelli", "mercedes"],
    [3, "Verstappen", "red_bull"],
    [4, "Antonelli", "mercedes"],
    [5, "Hamilton", "ferrari"],
    [6, "Pérez", "red_bull"],
    [7, "Antonellis", "ferrari"],
    [8, "Verstappen", "red_bull"],
  ];
  // Real circuits: mapTracks keeps only the races it has an outline for
  const CIRCUITS = [
    "Albert Park Grand Prix Circuit",
    "Shanghai International Circuit",
    "Suzuka Circuit",
    "Miami International Autodrome",
    "Circuit Gilles Villeneuve",
    "Circuit de Monaco",
    "Circuit de Barcelona-Catalunya",
    "Red Bull Ring",
    "Silverstone Circuit",
  ];
  const tracks = mapTracks([
    ...rows.map(([r, surname, team]) => race(100 + r, r, `Race ${r} Grand Prix`, CIRCUITS[r - 1], [surname, team, team])),
    race(200, 9, "Race 9 Grand Prix", CIRCUITS[8]),
  ]);
  it("runs on all nine tracks", () => expect(tracks).toHaveLength(9));
  const idx = (surname: string) => tracks.flatMap((t, i) => (t.winner?.surname === surname ? [i] : []));
  const face = (code: string, teamId: string | null = null) => [{ code, headshotUrl: null, teamId }] as BriefingLine["drivers"];

  it("gives a lone named winner's tracks, in the map's order", () => {
    const out = winsOf(aLine("Verstappen is champion.", face("VER", "red_bull")), tracks);
    expect(out).toEqual(idx("Verstappen"));
    expect(out).toHaveLength(2);
    expect([...out].sort((a, b) => a - b)).toEqual(out);
  });

  it("is empty for no line, and for a call that names nobody", () => {
    expect(winsOf(null, tracks)).toEqual([]);
    expect(winsOf(aLine("Level on points at the top."), tracks)).toEqual([]);
  });

  it("takes the face's winner when two are named and one of them is not the face", () => {
    const out = winsOf(aLine("Second is open: Verstappen 304, Hamilton 267.", face("VER", "red_bull")), tracks);
    expect(out).toEqual(idx("Verstappen"));
  });

  it("lets the face's code decide between two teammates named, and is empty when still tied", () => {
    const call = "Russell and Antonelli are level.";
    expect(winsOf(aLine(call, face("ANT", "mercedes")), tracks)).toEqual(idx("Antonelli"));
    expect(winsOf(aLine(call, face("RUS", "mercedes")), tracks)).toEqual(idx("Russell"));
    expect(winsOf(aLine(call, face("HAM", "mercedes")), tracks)).toEqual([]);
    expect(winsOf(aLine(call, []), tracks)).toEqual([]);
  });

  it("matches a possessive, not a longer name, and an accented surname", () => {
    expect(winsOf(aLine("Antonelli's lead is 20.", face("ANT", "mercedes")), tracks)).toEqual(idx("Antonelli"));
    // "Antonellis" is its own winner (round 7), not Antonelli with an s
    expect(winsOf(aLine("Antonellis is out.", face("ANT")), tracks)).toEqual(idx("Antonellis"));
    expect(winsOf(aLine("Antonelli is out.", face("ANT")), tracks)).not.toContain(idx("Antonellis")[0]);
    expect(winsOf(aLine("Pérez leads.", face("PER", "red_bull")), tracks)).toEqual(idx("Pérez"));
  });

  it("does not match a name inside a longer word", () => {
    const small = mapTracks([race(1, 1, "A Grand Prix", "Suzuka Circuit", ["Antonelli", "mercedes", "Mercedes"])]);
    expect(small).toHaveLength(1);
    expect(winsOf(aLine("Antonellis lead."), small)).toEqual([]);
    expect(winsOf(aLine("Antonelli's lead."), small)).toEqual([0]);
  });
});

describe("the opening line on the real fixtures", () => {
  const off = fixture<Briefing>("briefing/off-season-2026.json");
  const picture = off.picture as Extract<Briefing["picture"], { kind: "title_fight" }>;

  it("lights the calendar's 9 wins in the off-season, with rounds 22 and 23 unrun", () => {
    const tracks = mapTracks(calendar("seasons-2026-races.json"));
    expect(winsOf(openingLine(off.lines), tracks)).toHaveLength(9);
  });

  it("lights the briefing's own win count once every round is won", () => {
    const tracks = mapTracks(calendar("seasons-2026-races-final.json"));
    expect(tracks.every((t) => t.winner)).toBe(true);
    const wins = picture.drivers[0].wins;
    expect(wins).toBe(10);
    expect(winsOf(openingLine(off.lines), tracks)).toHaveLength(wins ?? -1);
  });

  it("lights 10 after Qatar, once the podium's winner is put on the stock calendar", () => {
    const qatar = fixture<Briefing>("briefing/after-race-qatar.json");
    const podium = qatar.picture as Extract<Briefing["picture"], { kind: "podium" }>;
    const p1 = podium.podium.find((s) => s.position === 1);
    expect(p1?.name).toMatch(/Antonelli/);
    const tracks = withRaceWinner(mapTracks(calendar("seasons-2026-races.json")), 195, p1);
    expect(winsOf(openingLine(qatar.lines), tracks)).toHaveLength(10);
  });
});

describe("engineerLine", () => {
  const line = aLine("Antonelli is the 2026 champion.", [{ code: "ANT", headshotUrl: null, teamId: "mercedes" }]);
  const run = mapTracks([
    race(1, 1, "Australian Grand Prix", "Albert Park", ["Antonelli", "mercedes", "Mercedes"]),
    race(2, 2, "Chinese Grand Prix", "Shanghai", ["Russell", "mercedes", "Mercedes"]),
  ]);
  const unrun = mapTracks([race(1, 1, "Australian Grand Prix", "Albert Park", ["Antonelli", "mercedes", "Mercedes"]), race(2, 2, "Chinese Grand Prix", "Shanghai")]);

  it("asks how that race was won when every track has a winner", () => {
    const out = engineerLine([line], run);
    expect(out.text).toBe("Antonelli is the 2026 champion. Click any track to ask me how that race was won.");
    expect(out.phoneText).toBe("Antonelli is the 2026 champion. Tap any track to ask me how that race was won.");
    expect(out.wins).toEqual(winsOf(line, run));
    expect(out.wins).toEqual([run.findIndex((t) => t.winner?.surname === "Antonelli")]);
  });

  it("asks about that race when a track has no winner", () => {
    const out = engineerLine([line], unrun);
    expect(out.text).toBe("Antonelli is the 2026 champion. Click any track to ask me about that race.");
    expect(out.phoneText).toBe("Antonelli is the 2026 champion. Tap any track to ask me about that race.");
  });

  // The craft pass, round 3 (S5): the invitation says what a click asks, and in race week and after a race it names
  // the race the lens parks on, as the field's offer does (trackQuestion)
  it("names the parked race: what to expect before it, how it was won after", () => {
    const title = aLine("Antonelli is champion: 111 points clear.", [{ code: "ANT", headshotUrl: null, teamId: "mercedes" }], "TITLE");
    const ahead = engineerLine([title], unrun, unrun[1]);
    expect(ahead.text).toBe("Antonelli is champion: 111 points clear. Click the\u00a0Chinese\u00a0GP to ask me what to expect.");
    expect(ahead.phoneText).toBe("Antonelli is champion: 111 points clear. Tap the\u00a0Chinese\u00a0GP to ask me what to expect.");
    expect(trackQuestion(unrun[1])).toBe("What should I know before the 2026 Chinese GP?");
    const after = engineerLine([title], run, run[1]);
    expect(after.text).toBe("Antonelli is champion: 111 points clear. Click the\u00a0Chinese\u00a0GP to ask me how it was won.");
    expect(trackQuestion(run[1])).toBe("How did Russell win the 2026 Chinese GP?");
  });

  it("is the invitation alone with no line, and the line alone with no tracks", () => {
    expect(engineerLine([], run)).toEqual({
      text: "Click any track to ask me how that race was won.",
      phoneText: "Tap any track to ask me how that race was won.",
      wins: [],
    });
    expect(engineerLine([aLine("Abu Dhabi, this Sunday.", [], "RACE WEEK")], unrun)).toEqual({
      text: "Click any track to ask me about that race.",
      phoneText: "Tap any track to ask me about that race.",
      wins: [],
    });
    expect(engineerLine([line], [])).toEqual({
      text: "Antonelli is the 2026 champion.",
      phoneText: "Antonelli is the 2026 champion.",
      wins: [],
    });
  });
});

// The craft pass, round 3 (S3): the line names the driver whose wins the map lights, in their team's colour, so the
// words are the map's key
describe("lineKey", () => {
  const tracks = mapTracks([
    race(1, 1, "Australian Grand Prix", "Albert Park", ["Russell", "mercedes", "Mercedes"]),
    race(2, 2, "Chinese Grand Prix", "Shanghai", ["Antonelli", "mercedes", "Mercedes"]),
  ]);
  const text = "Antonelli is the 2026 champion. Click any track to ask me how that race was won.";

  it("is the name of the driver whose wins the line lights, in their team's colour and its darker shade", () => {
    expect(lineKey(text, [1], tracks)).toEqual({
      name: "Antonelli",
      color: getTeamHexColor("mercedes"),
      dark: getTeamDarkHexColor("mercedes"),
    });
  });

  it("is none when the line lights nothing, or doesn't name that driver as a whole word", () => {
    expect(lineKey(text, [], tracks)).toBeNull();
    expect(lineKey(text, [0], tracks)).toBeNull();
    expect(lineKey("Antonellis everywhere.", [1], tracks)).toBeNull();
  });

  it("keeps a team's colour only where it reads as text: Red Bull, Ferrari and Audi not on the box, Cadillac's shade not on the page", () => {
    const champ = (ref: string, team: string) =>
      lineKey("Hadjar is the champion.", [0], mapTracks([race(1, 1, "Australian Grand Prix", "Albert Park", ["Hadjar", ref, team])]));
    for (const [ref, team] of [
      ["red_bull", "Red Bull"],
      ["ferrari", "Ferrari"],
      ["audi", "Audi"],
    ]) {
      expect(champ(ref, team)?.color).toBeNull();
    }
    expect(champ("cadillac", "Cadillac")?.dark).toBeNull();
    // The rest keep theirs, and the name stays the key either way
    expect(champ("mclaren", "McLaren")?.color).toBe(getTeamHexColor("mclaren"));
    expect(champ("ferrari", "Ferrari")?.dark).toBe(getTeamDarkHexColor("ferrari"));
    expect(champ("audi", "Audi")?.name).toBe("Hadjar");
  });

  it("checks against the grounds globals.css paints", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    expect(css).toContain(`--color-map-ink: ${KEY_GROUNDS.box};`);
    expect(css).toContain(`--color-map-chalk: ${KEY_GROUNDS.page};`);
  });
});

describe("lineParts", () => {
  it("splits the line round the name's first mention, each part with where it starts", () => {
    expect(lineParts("Antonelli is champion: Antonelli again.", "Antonelli")).toEqual([
      { text: "Antonelli", from: 0, key: true },
      { text: " is champion: Antonelli again.", from: 9, key: false },
    ]);
    expect(lineParts("So Antonelli won.", "Antonelli")).toEqual([
      { text: "So ", from: 0, key: false },
      { text: "Antonelli", from: 3, key: true },
      { text: " won.", from: 12, key: false },
    ]);
  });

  it("is the whole line with no name, or a name it doesn't hold", () => {
    const whole = [{ text: "Click any track.", from: 0, key: false }];
    expect(lineParts("Click any track.", null)).toEqual(whole);
    expect(lineParts("Click any track.", "Antonelli")).toEqual(whole);
  });
});

describe("the line's clock", () => {
  it("opens the lens first, then types the line from 1.4s, and rests after it before the tour moves", () => {
    expect([ENTRANCE.open, ENTRANCE.typeAt, ENTRANCE.cps, ENTRANCE.rest]).toEqual([150, 1400, 45, 1500]);
    // The lens is open before the first ring comes, and long before the line starts
    expect(ENTRANCE.open).toBeLessThan(ringAt(0, 0));
  });

  it("types nothing before it starts, then one character every 1/45 s, and all of it at the end", () => {
    expect(typedAt(1399, 74)).toBe(0);
    expect(typedAt(1400, 74)).toBe(0);
    expect(typedAt(1400 + 100, 74)).toBe(4);
    expect(typedAt(lineEndAt(74), 74)).toBe(74);
    expect(typedAt(99999, 74)).toBe(74);
    expect(typedAt(5000, 0)).toBe(0);
  });

  it("ends 74 characters at 3045 ms", () => {
    expect(lineEndAt(74)).toBe(3045);
    expect(lineEndAt(0)).toBe(1400);
  });

  it("takes the tour's first step a rest after the line ends", () => {
    expect(tourAt(81)).toBe(4700);
    expect(tourAt(0)).toBe(2900);
  });

  it("lights each win as the typing reaches its place, never before its line is drawn", () => {
    expect(winTimes([1, 2, 3], 74)).toEqual([1400, 1948, 2497]);
    // No line to type: a far track's own drawing (30 x 25 + 800) is what it waits for
    expect(winTimes([30], 0)).toEqual([1550]);
    expect(winTimes([], 74)).toEqual([]);
  });
});
