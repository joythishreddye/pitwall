import { describe, expect, it } from "vitest";
import type { Briefing } from "@/lib/schemas/briefing";
import type { RaceCalendarItem } from "@/lib/schemas/races";
import {
  NEUTRAL_TRACK,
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
  placeOf,
  scrollLens,
  trackLine,
  trackQuestion,
  winnerTextColor,
  withRaceWinner,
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
      // 74% of the cell, nudged by at most 4%: at least 22% of a cell between neighbours
      expect(w).toBeLessThanOrEqual(cw * 0.74 + 0.01);
      expect(h).toBeLessThanOrEqual(ch * 0.74 + 0.01);
      expect(Math.abs(c.rot)).toBeLessThanOrEqual(8);
    }
  });

  it("centres the short last row", () => {
    const last = layout.cells.slice(16);
    const mid = (last[0].x + last[last.length - 1].x) / 2;
    expect(Math.abs(mid - 720)).toBeLessThan(1440 / 8 * 0.08);
  });

  it("spaces each row evenly: the same gap between every pair of neighbours, the short last row too (his Dec 13 ask)", () => {
    const span = (i: number) => {
      const c = layout.cells[i];
      const a = Math.abs((c.rot * Math.PI) / 180);
      const w = (boxes[i].w * Math.cos(a) + boxes[i].h * Math.sin(a)) * c.s;
      return [c.x - w / 2, c.x + w / 2];
    };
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
    expect(trackLine({ winner: null, day: null })).toBe("Coming up");
  });

  it("keeps Red Bull and Ferrari names white at small sizes", () => {
    expect(winnerTextColor("red_bull")).toBe("#FFFFFF");
    expect(winnerTextColor("mercedes")).not.toBe("#FFFFFF");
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
    expect(week.line).toBe("The last race of 2026. Move over the other tracks to see who won there.");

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
    expect(after.line).toBe("The last race of 2026. Click any track to ask about it.");
    expect(after.phoneLine).toBe("The last race of 2026. Tap any track to ask about it.");

    const fromPole = mapWords({
      state: { kind: "after", raceId: 1388 },
      briefing: briefing({ kind: "podium", title: "", raceId: 1388, podium: [{ ...slot, position: 1, grid: 1 }] }),
      season: 2026,
      parked: { ...abuDhabi, round: 21 },
      roundsInSeason: 23,
    });
    // No winner's grid place anywhere (his Dec 13 answer 6)
    expect(fromPole.line).toBe("Round 21 of 23. Click any track to ask about it.");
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
