import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { replayPath } from "./files";
import { behindAt, driveLine, gapLine } from "./story";
import { between, placeAt, raceLaps, type Replay, type ReplayDriver, type ReplayEvent } from "./laps";
import { viewOf } from "./picture";

const file = (round: number, season = 2026) =>
  JSON.parse(readFileSync(new URL(`../../public/replays/${season}/${String(round).padStart(2, "0")}.json`, import.meta.url), "utf8")) as Replay;

/** A car that starts and finishes `pos`, unless told otherwise, on one set of hard tyres. */
function car(code: string, pos: number, laptimes: number[], more: Partial<ReplayDriver> = {}): ReplayDriver {
  return {
    code, name: code, last: code, team: "", teamId: "", number: "", pos, grid: pos, status: "Finished",
    laps: laptimes.length, raceTime: null, laptimes, stops: [], stints: [[1, laptimes.length, "H", 0]], ...more,
  };
}

function replay(laps: number, drivers: ReplayDriver[], rc: Partial<ReplayEvent>[] = []): Replay {
  return {
    season: 2026, round: 1, race: "", circuit: "", circuitId: "", date: "", laps, drivers,
    rc: rc.map((e) => ({ t: 0, lap: 1, kind: "", msg: "", ...e })),
  };
}

it("knows every season that has lap files", () => {
  const seasons = readdirSync(new URL("../../public/replays", import.meta.url)).filter((name) => /^\d{4}$/.test(name));
  for (const season of seasons) expect(replayPath(Number(season), 1), `${season} isn't in files.ts`).toBe(`/replays/${season}/01.json`);
});

describe("raceLaps", () => {
  it("places the cars by their summed lap times, and names the leader of every lap", () => {
    const race = raceLaps(replay(3, [car("A", 1, [92, 90, 88], { grid: 2 }), car("B", 2, [90, 91, 91], { grid: 1 })]));
    expect(race.by.A.places).toEqual([2, 2, 2, 1]);
    expect(race.by.B.places).toEqual([1, 1, 1, 2]);
    expect(race.leaders).toEqual(["B", "B", "B", "A"]);
    expect(race.by.A.gaps).toEqual([null, 2, 1, 0]);
    expect(between(race.by.A, race.by.B, 1)).toBe(2);
    expect(between(race.by.A, race.by.B, 3)).toBe(-2);
    expect(between(race.by.A, race.by.B, 0)).toBeNull();
  });

  it("keeps the car ahead that was ahead, when two share a time to the thousandth", () => {
    // 90.1 + 90.2 and 90.2 + 90.1 differ in the last bits; B led lap 1, and the finishing order says A first
    const race = raceLaps(replay(3, [car("A", 1, [90.2, 90.1, 90]), car("B", 2, [90.1, 90.2, 91])]));
    expect(race.leaders.slice(1)).toEqual(["B", "B", "A"]);
    expect(race.by.A.places.slice(1)).toEqual([2, 2, 1]);
  });

  it("has Vettel lead the two laps at Austin in 2022 that he led", () => {
    const { leaders } = raceLaps(file(19, 2022));
    expect(leaders.slice(38, 42)).toEqual(["PER", "VET", "VET", "HAM"]);
  });

  it("starts a car from the pit lane behind the grid", () => {
    const race = raceLaps(replay(1, [car("A", 1, [90]), car("P", 2, [91], { grid: 0 }), car("B", 3, [92], { grid: 2 })]));
    expect(race.by.P).toMatchObject({ start: 3, fromPits: true, places: [3, 2] });
  });

  it("starts it right behind the cars there are, when the grid has a gap", () => {
    // Pérez at Bahrain in 2021: 20 cars, nobody 11th on the grid, and he came from 20th to 5th
    const race = raceLaps(replay(1, [car("P", 1, [90], { grid: 0 }), car("A", 2, [91], { grid: 1 }), car("B", 3, [92], { grid: 3 })]));
    expect(race.by.P).toMatchObject({ start: 3, places: [3, 1] });
    expect(race.by.B).toMatchObject({ start: 3, places: [2, 3] });
  });

  it("starts with the first car away when the one on pole never started", () => {
    // Leclerc at Monaco in 2021
    const race = raceLaps(replay(1, [car("B", 1, [91], { grid: 2 }), car("C", 2, [92], { grid: 3 }), car("A", 3, [], { grid: 1, status: "Did not start", raceTime: null })]));
    expect(race.leaders).toEqual(["B", "B"]);
    expect(race.by.B).toMatchObject({ start: 2 });
  });

  it("keeps a car that never finished lap 1 at its place on the grid", () => {
    const race = raceLaps(replay(2, [car("A", 1, [90, 90]), car("X", 2, [], { status: "Retired" })]));
    expect(race.by.X).toMatchObject({ out: true, laps: 0, places: [2] });
    expect(placeAt(race.by.X, 2)).toBe(2);
  });

  it("hands the lead on when the leader is out", () => {
    const race = raceLaps(replay(2, [car("A", 1, [92, 90]), car("X", 2, [90], { status: "Retired" })]));
    expect(race.leaders).toEqual(["A", "X", "A"]);
  });

  it("ends a lapped car's race on its own last lap, and doesn't call it out", () => {
    const race = raceLaps(replay(2, [car("A", 1, [90, 90]), car("L", 2, [185], { status: "Lapped" })]));
    expect(race.by.L).toMatchObject({ out: false, laps: 1, places: [2, 2], gaps: [null, 95] });
  });

  it("takes the last lap's gap from the official times, and leaves the places as the cars crossed the line", () => {
    const race = raceLaps(replay(1, [car("A", 1, [91], { raceTime: 91 }), car("B", 2, [90], { raceTime: 95 })]));
    expect(race.by.B.gaps[1]).toBe(4);
    expect(race.by.B.places[1]).toBe(1);
  });

  it("times a red flag by the cars' wait, and counts none of the waits as a stop", () => {
    const wait = [{ lap: 2, dur: 1200 }, { lap: 4, dur: 20 }];
    const times = [90, 90, 1300, 120, 90, 90];
    const race = raceLaps(replay(6, [car("A", 1, times, { stops: wait }), car("B", 2, times.map((t) => t + 1), { stops: wait })], [{ kind: "red", lap: 2 }]));
    expect(race.pauses).toMatchObject([{ kind: "red", from: 2, to: 4, minutes: 20 }]);
    expect(race.by.B.gaps).toEqual([null, 1, null, null, null, 5, 6]);
    expect(race.by.A.stops.map((s) => s.lap)).toEqual([4]);
  });

  it("counts a car's short halt in the pits during a red flag as part of the stoppage", () => {
    const times = [90, 90, 1300, 120];
    const race = raceLaps(replay(4, [car("A", 1, times, { stops: [{ lap: 2, dur: 1200 }] }), car("B", 2, times, { stops: [{ lap: 1, dur: 1200 }, { lap: 2, dur: 60 }] }), car("C", 3, times, { stops: [{ lap: 2, dur: 1200 }, { lap: 4, dur: 22 }, { lap: 4, dur: 23 }] })], [{ kind: "red", lap: 2 }]));
    expect(race.by.B.stops).toEqual([]);
  });

  it("keeps a quick stop on the red flag's lap, made before the car's wait, as a stop", () => {
    const times = [90, 90, 1300, 120, 90];
    const stops = [{ lap: 2, dur: 22 }, { lap: 3, dur: 1200 }];
    const race = raceLaps(replay(5, [car("A", 1, times, { stops }), car("B", 2, times.map((t) => t + 1), { stops: [stops[1]] })], [{ kind: "red", lap: 2 }]));
    expect(race.by.A.stops.map((s) => s.lap)).toEqual([2]);
    expect(race.by.B.stops).toEqual([]);
  });

  it("keeps a repair before the wait, and a quick stop after the restart, as stops", () => {
    const times = [90, 90, 1300, 120, 90, 90];
    const stops = [{ lap: 2, dur: 90 }, { lap: 3, dur: 1200 }, { lap: 4, dur: 22 }];
    const cars = [car("A", 1, times, { stops }), car("B", 2, times.map((t) => t + 1), { stops: [stops[1]] })];
    for (const rc of [[{ kind: "red", lap: 2 }], []]) {
      const race = raceLaps(replay(6, cars, rc));
      expect(race.pauses).toHaveLength(1);
      expect(race.by.A.stops.map((s) => s.lap)).toEqual([2, 4]);
      expect(race.by.B.stops).toEqual([]);
    }
  });

  it("counts a second visit before the restart as the stoppage's, and a long repair before the wait as a stop", () => {
    const times = [90, 90, 90, 90, 90, 1900, 130, 90];
    const stops = [{ lap: 2, dur: 400 }, { lap: 5, dur: 1800 }, { lap: 6, dur: 33 }];
    const usual = [{ lap: 1, dur: 20 }, { lap: 5, dur: 1800 }, { lap: 8, dur: 21 }];
    for (const rc of [[{ kind: "red", lap: 5 }], []]) {
      const race = raceLaps(replay(8, [car("A", 1, times, { stops }), car("B", 2, times.map((t) => t + 1), { stops: usual })], rc));
      expect(race.pauses).toHaveLength(1);
      expect(race.by.A.stops.map((s) => s.lap)).toEqual([2]);
      expect(race.by.B.stops.map((s) => s.lap)).toEqual([1, 8]);
    }
  });

  it("ends a stoppage after the last lap that cars waited on, and counts none after the finish", () => {
    // Half the field waited on lap 3 and the leaders on lap 4, as at Zandvoort in 2023; a flag after the finish, as in Australia
    const cars = [car("A", 1, [90, 90, 100, 1900, 130, 90]), car("B", 2, [90, 91, 100, 1900, 130, 90]), car("C", 3, [90, 92, 1900, 200, 130, 90]), car("D", 4, [90, 93, 1900, 200, 130, 90]), car("E", 5, [90, 94, 1900, 200, 130, 90])];
    const race = raceLaps(replay(6, cars, [{ kind: "red", lap: 3, t: 250 }, { kind: "chequered", lap: 6, t: 2400 }, { kind: "red", lap: 6, t: 2500 }]));
    expect(race.pauses).toMatchObject([{ kind: "red", from: 3, to: 5, minutes: null }]);
  });

  it("doesn't stretch a stoppage over repairs begun after the restart", () => {
    // Two cars are in for over five minutes on lap 5, once everyone is racing again
    const raced = [90, 90, 100, 1500, 90, 90];
    const mended = [90, 90, 100, 1500, 420, 90];
    const cars = [car("A", 1, raced), car("B", 2, raced), car("C", 3, raced),
      ...["D", "E"].map((code, i) => car(code, 4 + i, mended, { stops: [{ lap: 3, dur: 1400 }, { lap: 5, dur: 340 }] }))];
    const race = raceLaps(replay(6, cars, [{ kind: "red", lap: 3, t: 250 }, { kind: "resume", lap: 4, t: 1000 }]));
    expect(race.pauses).toMatchObject([{ kind: "red", from: 3, to: 5 }]);
    expect(race.by.D.stops.map((s) => s.lap)).toEqual([5]);
  });

  it("leaves the next stoppage's wait out of the one before, when cars laps down wait on earlier laps", () => {
    const down = [91, 400, 150, 600, 90, 90];
    const cars = [car("A", 1, [90, 400, 90, 90, 400, 90]), car("B", 2, down), car("C", 3, down)];
    const race = raceLaps(replay(6, cars, [{ kind: "red", lap: 2, t: 150 }, { kind: "resume", lap: 2, t: 400 }, { kind: "red", lap: 5, t: 700 }, { kind: "resume", lap: 5, t: 1000 }]));
    expect(race.pauses).toMatchObject([{ kind: "red", from: 2, to: 3 }, { kind: "red", from: 5, to: 6 }]);
  });

  it("keeps a wait that goes on over the line, after the restart was announced", () => {
    // Race control says when it will resume ten minutes before it does, as in Australia in 2023
    const cars = ["A", "B", "C"].map((code, i) => car(code, i + 1, [90, 90, 700, 900, 90, 90]));
    const race = raceLaps(replay(6, cars, [{ kind: "red", lap: 3, t: 250 }, { kind: "resume", lap: 3, t: 800 }]));
    expect(race.pauses).toMatchObject([{ kind: "red", from: 3, to: 5 }]);
  });

  it("reads one stoppage when half the field waited on one lap and half on the next, and holds each car's gap", () => {
    // The leaders were over the line when the race stopped; the rest a lap down, as at Monaco in 2026
    const cars = [car("A", 1, [90, 90, 90, 1900, 90, 90]), car("B", 2, [91, 90, 90, 1899, 90, 90]), car("C", 3, [135, 136, 1905, 95, 90]), car("D", 4, [136, 136, 1905, 95, 90])];
    for (const rc of [[], [{ kind: "red", lap: 4, t: 280 }]]) {
      const race = raceLaps(replay(6, cars, rc));
      expect(race.pauses).toHaveLength(1);
      expect(race.pauses[0]).toMatchObject(rc.length ? { from: 4, to: 5 } : { inferred: 4, from: 3, to: 5 });
      expect(race.by.C.gaps[3]).toBeNull();
      expect(race.by.C.gaps[2]).toBe(91);
      expect(race.by.C.held.map((h) => h.lap)).toEqual(rc.length ? [3] : []);
    }
  });

  it("keeps the wait of a car laps down to its own stoppage, over the two laps the pit lane split it into", () => {
    // Bottas in Australia 2023, whose third red flag was longer than the second
    const file = JSON.parse(readFileSync(new URL("../../public/replays/2023/03.json", import.meta.url), "utf8")) as Replay;
    const { BOT, VER } = raceLaps(file).by;
    expect(BOT.held).toMatchObject([{ lap: 54, pause: { from: 55 } }]);
    expect(BOT.gaps.slice(54, 58)).toEqual([null, null, null, null]);
    expect(VER.held).toEqual([]);
  });

  it("tells a repair before a stoppage from the wait, and one stoppage's wait from the next one's", () => {
    // Repaired on lap 3 and out on lap 4, before the flag; then two flags, the second wait the shorter
    const cars = [
      car("A", 1, [90, 90, 90, 90, 1500, 100, 700, 90], { stops: [{ lap: 5, dur: 1400 }, { lap: 7, dur: 600 }] }),
      car("B", 2, [91, 90, 90, 90, 1499, 100, 700, 90], { stops: [{ lap: 5, dur: 1399 }, { lap: 7, dur: 600 }] }),
      car("C", 3, [92, 90, 400], { status: "Retired", stops: [{ lap: 3, dur: 330 }] }),
      // A lap down: it waits both out a lap earlier than the rest
      car("D", 4, [150, 140, 100, 1470, 100, 700, 90], { status: "Lapped", stops: [{ lap: 4, dur: 1390 }, { lap: 6, dur: 600 }] }),
    ];
    const race = raceLaps(replay(8, cars, [{ kind: "red", lap: 5, t: 600 }, { kind: "red", lap: 7, t: 1960 }]));
    expect(race.by.C.held).toEqual([]);
    expect(race.by.C.stops.map((s) => s.lap)).toEqual([3]);
    expect(race.by.D.held).toMatchObject([{ lap: 4, pause: { from: 5 } }, { lap: 6, pause: { from: 7 } }]);
    expect([...race.by.A.stops, ...race.by.D.stops]).toEqual([]);
  });

  it("counts a red flag past the last lap that counts, in a file with no chequered flag", () => {
    const cars = [car("A", 1, [90, 90, 90]), car("B", 2, [91, 90, 400])];
    const race = raceLaps(replay(3, cars, [{ kind: "red", lap: 4, t: 300 }]));
    expect(race.pauses).toMatchObject([{ from: 3, to: 3, ended: true, shown: 4 }]);
    expect(raceLaps(replay(3, cars, [{ kind: "red", lap: 3, t: 300 }])).pauses).toEqual([]);
  });

  it("tells a long repair on the lap before a wait from the wait", () => {
    const cars = [car("A", 1, [90, 90, 90, 90, 90, 1500, 90]), car("B", 2, [92, 90, 400, 1500, 90, 90], { status: "Lapped" })];
    expect(raceLaps(replay(7, cars, [{ kind: "red", lap: 6, t: 600 }])).by.B.held).toMatchObject([{ lap: 4 }]);
  });

  it("counts a red flag that ended the race, and the longest stay as the wait", () => {
    const stops = [{ lap: 3, dur: 1800 }, { lap: 4, dur: 400 }];
    const race = raceLaps(replay(5, [car("A", 1, [90, 90, 1900, 500, 90], { stops }), car("B", 2, [91, 90, 1900, 95, 90])], [{ kind: "red", lap: 3, t: 200 }, { kind: "red", lap: 5, t: 2700 }, { kind: "chequered", lap: 5, t: 3300 }]));
    expect(race.pauses).toMatchObject([{ from: 3 }, { from: 5 }]);
    expect(race.by.A.stops.map((s) => s.lap)).toEqual([4]);
  });

  it("knows a car that withdrew never started, and one that withdrew on the road did", () => {
    const gone = { status: "Withdrew", raceTime: null, grid: 0 };
    const race = raceLaps(replay(3, [car("A", 1, [90, 90, 90]), car("B", 2, [91], gone), car("C", 3, [], gone)]));
    expect(race.by.B).toMatchObject({ fromPits: true, laps: 1, out: true });
    expect(race.by.C).toMatchObject({ fromPits: false, laps: 0, out: true });
  });

  it("reads no stoppage into long repairs", () => {
    const race = raceLaps(replay(3, [car("A", 1, [90, 90, 90]), car("B", 2, [90, 700, 90]), car("C", 3, [90, 800, 90])]));
    expect(race.pauses).toEqual([]);
  });

  it("isn't thrown off by a car that stopped just before the stoppage", () => {
    const cars = [car("A", 1, [90, 90, 1900, 90]), car("B", 2, [91, 90, 1901, 90]), car("C", 3, [89, 89, 89], { status: "Retired" })];
    expect(raceLaps(replay(4, cars)).pauses).toMatchObject([{ kind: "red", inferred: 3 }]);
  });

  it("finds every real red flag in the lap times alone, and no other", () => {
    for (const season of [2023, 2024, 2025, 2026])
      for (const name of readdirSync(new URL(`../../public/replays/${season}`, import.meta.url)).filter((f) => /^\d\d\.json$/.test(f))) {
        const real = JSON.parse(readFileSync(new URL(`../../public/replays/${season}/${name}`, import.meta.url), "utf8")) as Replay;
        const red = (r: Replay) => raceLaps(r).pauses.filter((p) => p.kind === "red");
        const [told, shown] = [red(real), red({ ...real, rc: [] })];
        expect(shown.length, `${season}/${name}`).toBe(told.length);
        for (const [i, p] of told.entries()) expect(shown[i].from <= p.to && p.from <= shown[i].to, `${season}/${name}`).toBe(true);
      }
  });

  it("knows of tyres changed under a red flag only when the compound did", () => {
    const times = [90, 90, 1300, 120, 90];
    const stops = [{ lap: 2, dur: 1200 }];
    const cars = [
      car("A", 1, times, { stops, stints: [[1, 2, "M", 0], [3, 5, "H", 0]] }),
      car("B", 2, times.map((t) => t + 1), { stops, stints: [[1, 2, "M", 0], [3, 5, "M", 2]] }),
      car("C", 3, times.map((t) => t + 2), { stops }),
    ];
    const race = raceLaps(replay(5, cars, [{ kind: "red", lap: 2 }]));
    expect(race.cars.map((c) => c.redTyres)).toEqual([true, false, false]);
  });

  it("keeps a long repair in the pits as a stop when there was no red flag", () => {
    const race = raceLaps(replay(3, [car("A", 1, [90, 90, 90], { stops: [{ lap: 2, dur: 900 }] })]));
    expect(race.by.A.stops.map((s) => s.lap)).toEqual([2]);
  });

  it("runs a virtual safety car up to the safety car that takes over from it, and a safety car up to the red flag", () => {
    const times = [90, 90, 90, 90, 90, 90, 90, 90];
    const rc = [{ kind: "vsc", lap: 1 }, { kind: "sc", lap: 3 }, { kind: "sc_end", lap: 4 }, { kind: "sc", lap: 5 }, { kind: "red", lap: 7 }];
    const race = raceLaps(replay(8, [car("A", 1, times)], rc));
    expect(race.pauses.map((p) => [p.kind, p.from, p.to])).toEqual([["vsc", 1, 3], ["sc", 3, 4], ["sc", 5, 7], ["red", 7, 8]]);
  });

  it("runs a safety car that was never called in to the flag", () => {
    const race = raceLaps(replay(4, [car("A", 1, [90, 90, 90, 90])], [{ kind: "sc", lap: 3 }]));
    expect(race.pauses).toEqual([{ kind: "sc", from: 3, to: 4, minutes: null }]);
  });

  it("reads a stop's tyres whether the file counts them from the stop's lap or from the next", () => {
    const stops = [{ lap: 2, dur: 20 }, { lap: 3, dur: 20 }];
    const next = raceLaps(replay(4, [car("A", 1, [90, 90, 90, 90], { stops, stints: [[1, 2, "S", 0], [3, 3, "M", 0], [4, 4, "H", 0]] })]));
    const same = raceLaps(replay(4, [car("A", 1, [90, 90, 90, 90], { stops, stints: [[1, 1, "S", 0], [2, 2, "M", 0], [3, 4, "H", 0]] })]));
    const tyres = [{ lap: 2, from: "S", to: "M" }, { lap: 3, from: "M", to: "H" }];
    expect(next.by.A.stops).toEqual(tyres);
    expect(same.by.A.stops).toEqual(tyres);
  });
});

describe("the 2026 files", () => {
  it("hold a place from 1 to n for the n cars still running, on every lap of every race", () => {
    for (let round = 1; round <= 23; round++) {
      const race = raceLaps(file(round));
      for (let lap = 0; lap <= race.laps; lap++) {
        const places = race.cars.filter((c) => c.places[lap] !== undefined).map((c) => c.places[lap]).sort((a, b) => a - b);
        expect(places, `round ${round}, lap ${lap}`).toEqual(places.map((_, i) => i + 1));
      }
    }
  });

  it("read Monza, Singapore and Abu Dhabi as they were run", () => {
    const monza = raceLaps(file(13));
    expect(monza.by.ANT).toMatchObject({ start: 19, finish: 1 });
    expect(monza.pauses.find((p) => p.kind === "red")).toMatchObject({ from: 3, minutes: 31 });
    expect(monza.leaders.slice(49, 51)).toEqual(["RUS", "ANT"]);
    const singapore = raceLaps(file(17));
    expect(new Set(singapore.leaders)).toEqual(new Set(["VER"]));
    expect(singapore.by.LEC.gaps[62]).toBeCloseTo(7.335, 3);
    const abuDhabi = raceLaps(file(23));
    expect(abuDhabi.leaders.slice(55)).toEqual(["PIA", "PIA", "VER", "VER"]);
    // five seconds from the stewards moved Norris from fourth on the road to fifth
    expect(abuDhabi.by.NOR).toMatchObject({ finish: 5 });
    expect(abuDhabi.by.NOR.places[58]).toBe(4);
  });

  it("finds a stoppage in the lap times when no race control message is kept", () => {
    const stood = [90, 90, 1500, 100, 90, 90];
    const race = raceLaps(replay(6, [
      car("A", 1, stood, { stops: [{ lap: 3, dur: 1410 }, { lap: 5, dur: 22 }] }),
      car("B", 2, stood.map((t) => t + 1), { stops: [{ lap: 3, dur: 1400 }] }),
    ]));
    expect(race.pauses).toMatchObject([{ kind: "red", inferred: 3, from: 2, to: 4, minutes: 23 }]);
    // Waiting out the stoppage isn't a stop, and the field was bunched, so no gap is told
    expect(race.by.A.stops.map((s) => s.lap)).toEqual([5]);
    expect(race.by.B.gaps.slice(2, 5)).toEqual([null, null, null]);
    expect(race.stops).toBe(true);
  });

  it("finds it too when the line split the winner's own wait in two", () => {
    const others = [..."BCDEFGHIJ"].map((code, i) => car(code, i + 2, [91 + i, 800, 90, 90]));
    const race = raceLaps(replay(4, [car("A", 1, [90, 400, 400, 90]), ...others]));
    expect(race.pauses).toMatchObject([{ kind: "red", inferred: 2, from: 1, to: 3 }]);
  });

  it("tells one stoppage once when the line split most cars' wait in two", () => {
    for (const wholes of [4, 1]) {
      const cars = [..."ABCDEFGHIJ"].map((code, i) => car(code, i + 1, i < wholes ? [90 + i, 1900, 120, 90] : [95 + i, 900, 1120, 92]));
      expect(raceLaps(replay(4, cars)).pauses.map((p) => p.inferred)).toEqual([2]);
    }
  });

  it("tells two stoppages apart when one car in ten waited through both", () => {
    const cars = [..."ABCDEFGHI"].map((code, i) => car(code, i + 1, [90, 700, 90, 700, 90]));
    const race = raceLaps(replay(5, [...cars, car("J", 10, [90, 1500, 90])]));
    expect(race.pauses.map((p) => p.inferred)).toEqual([2, 4]);
  });

  it("tells two stoppages apart when one car's lap touches both", () => {
    const others = [..."BCDEFGHIJ"].map((code, i) => car(code, i + 2, [91 + i, 699, 800, 90, 90]));
    const race = raceLaps(replay(5, [car("A", 1, [90, 710, 400, 400, 90]), ...others]));
    expect(race.pauses.map((p) => p.inferred)).toEqual([2, 3]);
  });

  it("counts no stop on a lap the whole field came through the pit lane, but for a car that took longer", () => {
    // Portugal 2021: every car on laps 2 and 3, as slow as the race's stops; and one that changed tyres on the way
    const visits = (...stops: [number, number][]) => ({ stints: [], stops: stops.map(([lap, dur]) => ({ lap, dur })) });
    const race = raceLaps(replay(8, [
      car("A", 1, Array(8).fill(90), visits([2, 22.0], [5, 22.4])),
      car("B", 2, Array(8).fill(91), visits([2, 21.9])),
      car("C", 3, Array(8).fill(92), visits([2, 23.5], [6, 22.6])),
      car("D", 4, Array(8).fill(93), visits([2, 26.8])),
      car("E", 5, Array(8).fill(94), visits([2, 22.1])),
    ]));
    expect(race.led).toEqual([2]);
    expect(race.by.A).toMatchObject({ passes: [2], stops: [{ lap: 5 }] });
    expect(race.by.C).toMatchObject({ passes: [2], stops: [{ lap: 6 }] });
    expect(race.by.D).toMatchObject({ passes: [], stops: [{ lap: 2 }] });
    expect(driveLine(race, race.by.B, 2)).toBe("B went through the pit lane with the whole field and was 2nd at the line.");
  });

  it("gives a car with an estimated lap its places, and no gaps from that lap on", () => {
    const cars = [car("A", 1, [90, 90, 90, 90]), car("B", 2, [91, 91, 91, 91])];
    const race = raceLaps({ ...replay(4, cars), checks: { estimatedLaps: [{ code: "B", lap: 3 }] } });
    expect(race.by.B.places.slice(1)).toEqual([2, 2, 2, 2]);
    expect(race.by.B.gaps.slice(1, 4)).toEqual([1, 2, null]);
    expect(driveLine(race, race.by.B, 3)).toBe("B was 2nd.");
    expect(gapLine(race, race.by.B, race.by.A, 3)).toBe("A was ahead of B.");
    // Never "Leading", for want of a gap
    expect([1, 2, 3].map((lap) => behindAt(race, race.by.B, lap, 1))).toEqual(["+1.0 s", "+2.0 s", ""]);
    expect([3, 4].map((lap) => behindAt(race, race.by.A, lap, 3))).toEqual(["Leading", "Winner"]);
    // Nor a picture of the gap between them, past what's known
    expect(viewOf({ kind: "gap", drivers: ["A", "B"], from: 1, to: 2 }, race)).toMatchObject({ kind: "gap", to: 2 });
    expect(viewOf({ kind: "gap", drivers: ["A", "B"], from: 1, to: 3 }, race)).toBeNull();
  });

  it("still sees the field led through when one car went to its garage, unlisted", () => {
    // Spa 2018: 16 of 17 on lap 1, and Ricciardo's next lap took eight minutes
    const through = { stints: [], stops: [{ lap: 1, dur: 20 }] };
    const field = [..."ABCDEFGHI"].map((code, i) => car(code, i + 1, [150 + i, 180, 90, 90], through));
    const race = (...next: number[]) => raceLaps(replay(4, [...field, ...next.map((t, i) => car(`X${i}`, 10 + i, [160 + i, t, 90]))]));
    expect(race(520).led).toEqual([1]);
    expect(race(520).by.A).toMatchObject({ passes: [1], stops: [] });
    // One that stayed out on the track is another matter
    expect(race(181).led).toEqual([]);
    // So are more than one in ten: most likely a stoppage
    expect(race(520, 520).led).toEqual([]);
    // A repair on the source's list, a minute and a half long, is no different
    const listed = (dur: number | null) => car("X", 10, [160, 255, 90], { stints: [], stops: [{ lap: 1, dur }] });
    expect(raceLaps(replay(4, [...field, listed(95)])).led).toEqual([1]);
    // One with no time on the list could be a stop like any other
    expect(raceLaps(replay(4, [...field, listed(null)])).led).toEqual([]);
  });

  it("doesn't take the tyres a car started on for new ones, on a lap 1 through the pit lane", () => {
    const through = { stops: [{ lap: 1, dur: 22 }], stints: [[1, 8, "H", 0]] as ReplayDriver["stints"] };
    const race = raceLaps(replay(8, [..."ABCDE"].map((code, i) => car(code, i + 1, Array(8).fill(90 + i), through))));
    expect(race.led).toEqual([1]);
    expect(race.by.C).toMatchObject({ passes: [1], stops: [] });
  });

  it("keeps the stops of a lap on which the whole field changed tyres", () => {
    const wet = { stops: [{ lap: 4, dur: 22 }], stints: [[1, 4, "M", 1], [5, 8, "W", 0]] as ReplayDriver["stints"] };
    const race = raceLaps(replay(8, [..."ABCDE"].map((code, i) => car(code, i + 1, Array(8).fill(90 + i), wet))));
    expect(race.led).toEqual([]);
    expect(race.by.C).toMatchObject({ passes: [], stops: [{ lap: 4, from: "M", to: "W" }] });
  });

  it("counts no stop for a car led through the pit lane, where the tyres aren't known", () => {
    // Baku 2021: 15 seconds on lap 47, behind the safety car, where a stop took 20
    const visits = (...stops: [number, number][]) => ({ stints: [], stops: stops.map(([lap, dur]) => ({ lap, dur })) });
    const race = raceLaps(replay(8, [
      car("A", 1, Array(8).fill(90), visits([2, 20.1], [6, 15.2])),
      car("B", 2, Array(8).fill(91), visits([3, 19.8], [6, 15.1])),
      car("C", 3, Array(8).fill(92), visits([3, 20.4], [5, 17.6])),
      car("D", 4, Array(8).fill(93), visits([4, 20.2])),
    ]));
    expect(race.by.A.stops).toEqual([{ lap: 2, from: null, to: null }]);
    expect(race.by.A.passes).toEqual([6]);
    expect(race.by.C.stops.map((s) => s.lap)).toEqual([3, 5]);
  });

  it("says no stop is known when nobody has one", () => {
    expect(raceLaps(replay(1, [car("A", 1, [90])])).stops).toBe(false);
  });

  it("lets a disqualified car drive to the end, unless it stopped long before", () => {
    const race = raceLaps(replay(8, [
      car("A", 1, Array(8).fill(90)),
      car("D", 2, Array(8).fill(89), { status: "Disqualified" }),
      car("B", 3, Array(2).fill(91), { status: "Disqualified" }),
    ]));
    expect(race.by.D).toMatchObject({ out: false, disqualified: true });
    expect(race.by.D.places[8]).toBe(1);
    expect(race.by.B).toMatchObject({ out: true, disqualified: false });
  });

  it("doesn't take a delayed start for a stoppage", () => {
    const drivers = [car("A", 1, [90, 90, 90])];
    expect(raceLaps(replay(3, drivers, [{ kind: "red", lap: 1, t: -4000 }])).pauses).toEqual([]);
    expect(raceLaps(replay(3, drivers, [{ kind: "red", lap: 1, t: 40 }])).pauses).toHaveLength(1);
  });
});
