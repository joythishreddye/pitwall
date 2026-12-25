import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ReplaySchema } from "@/lib/schemas/replay";
import { RaceDetailSchema, type RaceResult } from "@/lib/schemas/races";
import { formatDay } from "./day";
import { endsAnswers, endsStory } from "./ends";
import { replayPath } from "./files";
import { viewOf } from "./picture";
import { resultOf } from "./result";
import { storyOf } from "./story";

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
const monza = RaceDetailSchema.parse(read("e2e/fixtures/api/races-186.json"));
const laps = ReplaySchema.parse(read("public/replays/2026/13.json"));
const finished = (r: { rows: { place: string }[] }) => (car: { finish: number }) => /^\d+$/.test(r.rows[car.finish - 1].place);

describe("a race's lap file", () => {
  it("is known from the season's index, never asked for otherwise", () => {
    expect(replayPath(2026, 3)).toBe("/replays/2026/03.json");
    expect(replayPath(2026, 24)).toBeNull();
    expect(replayPath(1990, 3)).toBeNull();
  });

  it("holds what the page reads, for every race of the season", () => {
    for (const round of read("public/replays/2026/index.json").rounds) {
      const path = replayPath(2026, round) as string;
      expect(ReplaySchema.safeParse(read(`public${path}`)).success, path).toBe(true);
    }
  });
});

describe("resultOf", () => {
  it("gives a row a car in the official order, with its best lap from the lap file", () => {
    const { rows, race, lastColumn, colours } = resultOf(monza.results, laps)!;
    expect(rows).toHaveLength(22);
    expect(rows[0]).toEqual({
      code: "ANT", place: "1", name: "Andrea Kimi Antonelli", href: "/drivers/antonelli", team: "Mercedes",
      start: "19", time: "1:51:15.281", points: "25", last: "1:23.504", fastest: true,
    });
    expect(rows[1]).toMatchObject({ place: "2", time: "+3.857", fastest: false });
    expect(rows[15]).toMatchObject({ place: "16", time: "+1 lap" });
    expect(rows[21]).toMatchObject({ place: "Out", time: "Retired" });
    expect(lastColumn).toBe("Best lap");
    expect(race.ends).toBe(false);
    expect(race.cars.map((c) => c.code)).toEqual(rows.map((r) => r.code));
    expect(colours.ANT).toBe("#27F4D2");
  });

  it("doesn't believe a race time shorter than the car's placed ahead", () => {
    // Alonso, eighth in Portugal in 2021: 1.808 seconds behind in the source, and 1:04.808 by his laps
    const [first, second, third, ...rest] = monza.results;
    const slipped = { ...third, time_millis: (third.time_millis as number) - 63_000 };
    const { race, rows } = resultOf([first, second, slipped, ...rest], laps)!;
    const right = resultOf(monza.results, laps)!;
    expect(rows[2].time).toBe(right.rows[2].time);
    expect(race.cars[2].gaps[race.laps]).toBeCloseTo(right.race.cars[2].gaps[race.laps] as number, 3);
  });

  it("keeps the official time where it fits the order, whatever the laps add up to", () => {
    const [first, second, third, ...rest] = monza.results;
    const file = { ...laps, drivers: laps.drivers.map((d) => (d.code === third.driver.code ? { ...d, laptimes: d.laptimes.map((s, i) => (i === 20 ? s + 10 : s)) } : d)) };
    expect(resultOf([first, second, third, ...rest], file)!.rows[2].time).toBe(resultOf(monza.results, laps)!.rows[2].time);
  });

  it("follows the official order when it has changed since the file was made", () => {
    const [first, second, ...rest] = monza.results;
    const swapped = [{ ...second, position: 1, position_text: "1" }, { ...first, position: 2, position_text: "2" }, ...rest];
    const { race, rows } = resultOf(swapped, laps)!;
    expect(race.cars.slice(0, 2).map((c) => [c.code, c.finish])).toEqual([["RUS", 1], ["ANT", 2]]);
    expect(rows[0].code).toBe("RUS");
  });

  it("takes a time penalty and a disqualification given since the file was made", () => {
    // Five seconds added to Antonelli, who then finished 1.143 seconds behind Russell
    const [first, second, ...rest] = monza.results;
    const swapped = [
      { ...second, position: 1, position_text: "1" },
      { ...first, position: 2, position_text: "2", time_millis: (first.time_millis as number) + 5000 },
      ...rest,
    ];
    const { race, rows } = resultOf(swapped, laps)!;
    expect(rows[1].time).toBe("+1.143");
    expect(race.by.ANT.gaps[race.laps]).toBeCloseTo(1.143, 3);
    expect(storyOf(race).headline).toBe("Russell wins by 1.143 seconds.");

    const gone = [{ ...second, position: 1, position_text: "1" }, ...rest, { ...first, position: 22, position_text: "D", status: "Disqualified" }];
    const without = resultOf(gone, laps)!;
    expect(without.rows[21].place).toBe("DSQ");
    expect(without.race.by.ANT).toMatchObject({ disqualified: true, finish: 22 });
  });

  it("joins the start to the finish without a lap file, or with one for other cars", () => {
    for (const replay of [null, { ...laps, drivers: laps.drivers.slice(1) }]) {
      const { race, rows, lastColumn } = resultOf(monza.results, replay)!;
      expect(race).toMatchObject({ ends: true, laps: 1 });
      expect(race.by.antonelli.places).toEqual([19, 1]);
      expect(race.by.russell.gaps).toEqual([null, 3.857]);
      expect(race.by.ocon.gaps).toEqual([null, null]);
      expect(lastColumn).toBe("Laps");
      expect(rows[0]).toMatchObject({ code: "antonelli", last: "53", fastest: false });
    }
  });

  it("starts a car from the pit lane behind the grid, with every place used once", () => {
    const pits = monza.results.map((r, i): RaceResult => (i === 0 ? { ...r, grid: 0 } : r));
    const { race, rows } = resultOf(pits, null)!;
    expect(rows[0].start).toBe("Pits");
    expect(race.by.antonelli).toMatchObject({ fromPits: true, places: [22, 1] });
    expect(race.cars.map((c) => c.places[0]).sort((a, b) => a - b)).toEqual(Array.from({ length: 22 }, (_, i) => i + 1));
  });

  it("says why a car has no place", () => {
    const row = (position_text: string, more: { laps?: number; grid?: number } = {}) => resultOf([monza.results[0], { ...monza.results[1], position_text, ...more }], null)!.rows[1];
    expect(["R", "D", "E", "N", "F", "?"].map((t) => row(t).place)).toEqual(["Out", "DSQ", "DSQ", "NC", "DNQ", "Out"]);
    // Some cars that broke down are marked as withdrawn too
    expect(row("W", { laps: 0, grid: 0 })).toMatchObject({ place: "DNS", start: "—" });
    expect(row("W", { laps: 47, grid: 0 })).toMatchObject({ place: "Out", start: "Pits" });
  });

  it("has nothing to give before there's a result", () => {
    expect(resultOf([], laps)).toBeNull();
  });
});

describe("a race with only its start and finish", () => {
  const result = resultOf(monza.results, null)!;

  it("tells the result, and why its line is straight", () => {
    expect(endsStory(result.race, "none")).toMatchObject({
      view: { kind: "drive", driver: "antonelli", from: 0, to: 1 },
      headline: "Antonelli wins from 19th.",
      line: "3.857 seconds ahead of Russell. There's no lap-by-lap data for this race, so the line only joins the start to the finish.",
    });
    expect(endsStory(result.race, "failed").line).toContain("The lap-by-lap data didn't load,");
  });

  it("answers only what a result can", () => {
    expect(endsAnswers(result.race, finished(result)).map((a) => a.answer)).toEqual([
      "Antonelli finished 3.857 seconds ahead of Russell.",
      "Antonelli, up 18 places: 19th on the grid, 1st at the flag.",
    ]);
  });
});

describe("viewOf, the chat's picture", () => {
  const { race } = resultOf(monza.results, laps)!;

  it("draws a car's race, a gap, and a moment as the race up to it", () => {
    expect(viewOf({ kind: "drive", drivers: ["VER"], from: 0, to: 53 }, race)).toEqual({ kind: "drive", driver: "VER", from: 0, to: 53 });
    expect(viewOf({ kind: "gap", drivers: ["ANT", "RUS"], from: 29, to: 53 }, race)).toEqual({ kind: "gap", drivers: ["ANT", "RUS"], from: 29, to: 53 });
    expect(viewOf({ kind: "moment", drivers: ["VER", "NOR"], at: 28 }, race)).toEqual({ kind: "drive", driver: "VER", from: 0, to: 53, stop: 28 });
    expect(viewOf({ kind: "moment", drivers: [], at: 3 }, race)).toMatchObject({ driver: "ANT", stop: 3 });
  });

  it("draws nothing that doesn't fit the race", () => {
    for (const picture of [
      null,
      "gap",
      { kind: "none" },
      { kind: "drive", drivers: ["SEN"], from: 0, to: 53 },
      { kind: "drive", drivers: ["constructor"], from: 0, to: 5 },
      { kind: "drive", drivers: ["VER"], from: 0, to: 54 },
      { kind: "drive", drivers: ["VER"], from: 20, to: 20 },
      { kind: "drive", drivers: ["ALO"], from: 0, to: 53 }, // out after 23 laps
      { kind: "gap", drivers: ["ANT", "ANT"], from: 1, to: 53 },
      { kind: "gap", drivers: ["ANT", "RUS"], from: 0, to: 53 }, // no gap on the grid
      { kind: "gap", drivers: ["ANT"], from: 1, to: 53 },
      { kind: "moment", drivers: ["LEC"], at: 3 }, // out on lap 1
      { kind: "moment", drivers: ["ANT"], at: 2.5 },
    ]) {
      expect(viewOf(picture, race), JSON.stringify(picture)).toBeNull();
    }
    expect(viewOf({ kind: "drive", drivers: ["VER"], from: 0, to: 1 }, resultOf(monza.results, null)!.race)).toBeNull();
  });
});

describe("formatDay", () => {
  it("writes the day in full", () => {
    expect(formatDay("2026-09-06", true)).toBe("6 September 2026");
    expect(formatDay("2026-12-06")).toBe("6 December");
    expect(formatDay(null)).toBe("Date to be confirmed");
  });
});
