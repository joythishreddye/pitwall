import { describe, expect, it } from "vitest";
import type { Briefing } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import {
  NEUTRAL_TRACK,
  askPlaceholder,
  fitScale,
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
  lensAt,
  lineAt,
  pingAt,
  ringAt,
  type Box,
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
  const layout = laptopLayout(boxes, 1440, 900, 90, 240);
  const rowsOf = (l: typeof layout, counts: number[]) => {
    let at = 0;
    return counts.map((n) => l.cells.slice(at, (at += n)));
  };

  it("makes the mockup's 8 by 3 grid at 1440 and keeps every track inside its own cell", () => {
    const cw = 1440 / 8;
    const ch = (900 - 90 - 240) / 3;
    const rows = new Set(layout.cells.map((c) => Math.floor((c.y - 90) / ch)));
    expect(rows.size).toBe(3);
    for (const [i, c] of layout.cells.entries()) {
      const b = boxes[i];
      const a = Math.abs((c.rot * Math.PI) / 180);
      const w = (b.w * Math.cos(a) + b.h * Math.sin(a)) * c.s;
      const h = (b.w * Math.sin(a) + b.h * Math.cos(a)) * c.s;
      // 74% of the cell's width and 60% of its height: the rest is room between rows for the lens
      expect(w).toBeLessThanOrEqual(cw * 0.74 + 0.01);
      expect(h).toBeLessThanOrEqual(ch * 0.6 + 0.01);
      expect(c.hw).toBeCloseTo(w / 2, 5);
      expect(c.hh).toBeCloseTo(h / 2, 5);
      expect(Math.abs(c.rot)).toBeLessThanOrEqual(8);
    }
  });

  it("centres the short last row", () => {
    const last = layout.cells.slice(16);
    const mid = (last[0].x + last[last.length - 1].x) / 2;
    expect(Math.abs(mid - 720)).toBeLessThan(1440 / 8 * 0.08);
  });

  it("spaces each row evenly: the same gap between every pair of neighbours, the short last row too (his Dec 13 ask)", () => {
    const span = (i: number) => [layout.cells[i].x - layout.cells[i].hw, layout.cells[i].x + layout.cells[i].hw];
    const gaps = (from: number, to: number) =>
      Array.from({ length: to - from - 1 }, (_, k) => span(from + k + 1)[0] - span(from + k)[1]);
    const rows = [gaps(0, 8), gaps(8, 16), gaps(16, 23)];
    for (const row of rows) {
      expect(Math.max(...row) - Math.min(...row)).toBeLessThan(0.5);
      expect(Math.min(...row)).toBeGreaterThan((1440 / 8) * 0.2);
    }
    expect(Math.abs(rows[2][0] - (rows[0][0] + rows[1][0]) / 2)).toBeLessThan(0.5);
    // A full row's margins are half a gap, so the rows line up at both edges
    expect(span(0)[0]).toBeCloseTo(rows[0][0] / 2, 1);
    expect(1440 - span(7)[1]).toBeCloseTo(rows[0][0] / 2, 1);
  });

  it("sizes the lens by the cell, at most 170px", () => {
    expect(layout.r).toBeGreaterThan(100);
    expect(layout.r).toBeLessThanOrEqual(170);
  });

  // A 1440 x 900 window: the map from just under the top bar down to the headline (his Dec 13 look)
  const real = laptopLayout(boxes, 1440, 828, 16, 264);

  it("leaves the rows above and below clear of a lens on any track: more room between rows, not a smaller lens (his Dec 13 look)", () => {
    const rows = rowsOf(real, [8, 8, 7]);
    for (let k = 0; k + 1 < rows.length; k++) {
      for (const a of rows[k]) {
        for (const b of rows[k + 1]) {
          expect(b.y - b.hh - a.y).toBeGreaterThanOrEqual(real.r * 0.95);
          expect(b.y - (a.y + a.hh)).toBeGreaterThanOrEqual(real.r * 0.95);
        }
      }
    }
    // As big as the lens he saw on the first build at this size (min(180, 183) x 0.74 = 133), within a few px
    expect(real.r).toBeGreaterThanOrEqual(128);
  });

  it("takes the whole height down to the headline: no room is kept for an answer, which opens over the map's corner", () => {
    // The craft pass (Dec 14): keeping the longest answer's room free left a hole beside the last row on a wide
    // window and crushed the map on a short laptop. Rows fill the height between the top margin and the headline
    const l = laptopLayout(boxes, 1440, 828, 16, 264);
    const rows = [...new Set(l.cells.map((c) => Math.round(c.y)))];
    expect(rows).toHaveLength(3);
    const ch = (828 - 16 - 264) / 3;
    rows.forEach((y, r) => expect(y).toBeCloseTo(16 + (r + 0.5) * ch, 0));
    // On a short laptop (1280x720: 655px under the top bar, a two-line headline) the tracks stay a fair size
    const short = laptopLayout(boxes, 1280, 655, 16, 244);
    expect(medianScale(short.cells)).toBeGreaterThan(medianScale(l.cells) * 0.6);
    expect(short.r).toBeGreaterThan(80);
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
  it("draws the tracks in the map's order, then ripples each one's rings out from its line, innermost first", () => {
    expect([lineAt(0), lineAt(1), lineAt(22)]).toEqual([0, 45, 990]);
    // A track's rings come once its line is well on its way, one after another outward, and the ping with the widest
    expect([0, 1, 2, 3, 4].map((j) => ringAt(0, j))).toEqual([700, 750, 800, 850, 900]);
    expect(ringAt(2, 0) - lineAt(2)).toBe(ENTRANCE.ringLead);
    expect(pingAt(0, 5)).toBe(ringAt(0, 4));
    expect(pingAt(3, 1)).toBe(ringAt(3, 0));
  });

  it("opens the lens where the drawing ends on a laptop, and after the first track's rings on a phone", () => {
    // 23 tracks: as the last one's rings start, while its line finishes
    expect(lensAt(23, false, 5)).toBe(ringAt(22, 0));
    expect(lensAt(23, false, 5)).toBeLessThan(lineAt(22) + ENTRANCE.draw);
    // On a phone the rest of the column is out of view: once the first track's rings are all in
    expect(lensAt(23, true, 5)).toBe(ringAt(0, 4) + ENTRANCE.ring);
    // A season of one track still opens it
    expect(lensAt(1, false, 5)).toBe(ringAt(0, 0));
    expect(lensAt(0, false, 5)).toBe(ringAt(0, 0));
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
    expect(trackQuestion(aus)).toBe("How did Russell win the 2026 Australian Grand Prix?");
    expect(trackQuestion(qatar)).toBe("What should I know before the 2026 Qatar Grand Prix?");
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
      roundsInSeason: 23,
    });
    expect(off.headline).toBe("The 2026 season, track by track.");
    // The line says what the engineer does, not how to hover (the lens teaches that)
    expect(off.line).toBe("Click a track to ask the AI race engineer. It answers from every Grand Prix since 2018.");
    expect(off.phoneLine).toBe("Tap a track to ask the AI race engineer. It answers from every Grand Prix since 2018.");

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
      roundsInSeason: 23,
    });
    expect(week.headline).toBe("Abu Dhabi, this Sunday.");
    expect(week.line).toBe("The last race of 2026. Click any track to ask the AI race engineer.");

    const soon = mapWords({
      state: { kind: "week", season: 2026, circuit: "Yas Marina Circuit", raceStart: sessions.raceStart, phase: "results_soon", stale: false },
      briefing: briefing(sessions, "Abu Dhabi Grand Prix"),
      season: 2026,
      parked: abuDhabi,
      roundsInSeason: 23,
    });
    expect(soon.headline).toBe("Abu Dhabi: the result is coming in.");

    // Past the briefing's validUntil with no fresh one, the page stops saying the race is on
    const gone = mapWords({
      state: { kind: "week", season: 2026, circuit: "Yas Marina Circuit", raceStart: sessions.raceStart, phase: "under_way", stale: true },
      briefing: briefing(sessions, "Abu Dhabi Grand Prix"),
      season: 2026,
      parked: abuDhabi,
      roundsInSeason: 23,
    });
    expect(gone.headline).toBe("Abu Dhabi: checking for the latest.");

    const slot = { code: "VER", driverRef: "max_verstappen", name: "Max Verstappen", team: "Red Bull", teamId: "red_bull", headshotUrl: null };
    const after = mapWords({
      state: { kind: "after", raceId: 1388 },
      briefing: briefing({ kind: "podium", title: "", raceId: 1388, podium: [{ ...slot, position: 1, grid: 4 }] }),
      season: 2026,
      parked: abuDhabi,
      roundsInSeason: 23,
    });
    expect(after.headline).toBe("Verstappen wins in Abu Dhabi.");
    expect(after.line).toBe("The last race of 2026. Click any track to ask the AI race engineer.");
    expect(after.phoneLine).toBe("The last race of 2026. Tap any track to ask the AI race engineer.");

    const fromPole = mapWords({
      state: { kind: "after", raceId: 1388 },
      briefing: briefing({ kind: "podium", title: "", raceId: 1388, podium: [{ ...slot, position: 1, grid: 1 }] }),
      season: 2026,
      parked: { ...abuDhabi, round: 21 },
      roundsInSeason: 23,
    });
    // No winner's grid place anywhere (his Dec 13 answer 6)
    expect(fromPole.line).toBe("Round 21 of 23. Click any track to ask the AI race engineer.");
  });

  it("offers the parked race's own question in race week and after a race, and the briefing's first in the off-season", () => {
    const chips = ["Who won the 2026 Abu Dhabi Grand Prix?", "Who scored points?"];
    const won = { ...abuDhabi, winner: { surname: "Verstappen", team: "Red Bull", teamRef: "red_bull" } };
    expect(askPlaceholder({ kind: "after", raceId: 1388 }, won, chips)).toBe(
      "How did Verstappen win the 2026 Abu Dhabi Grand Prix?",
    );
    const week = { kind: "week" as const, season: 2026, circuit: "Yas Marina Circuit", raceStart: "2026-12-06T13:00:00Z", phase: "countdown" as const, stale: false };
    expect(askPlaceholder(week, abuDhabi, ["When does the race start?"])).toBe(
      "What should I know before the 2026 Abu Dhabi Grand Prix?",
    );
    expect(askPlaceholder({ kind: "off", season: 2026 }, null, ["How did Antonelli win the 2026 title?"])).toBe(
      "How did Antonelli win the 2026 title?",
    );
    // No parked race and no question from the briefing: still something to ask
    expect(askPlaceholder(week, null, [])).toBe("Ask anything about Formula 1");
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
