import { describe, expect, it } from "vitest";
import calendar from "@/e2e/fixtures/api/seasons-2026-races-final.json";
import part from "@/e2e/fixtures/api/seasons-2026-races.json";
import { RaceCalendarSchema, type RaceCalendarItem } from "@/lib/schemas/races";
import type { RaceLine } from "./lines";
import { atRest, labelOf, seasonOf, shortDay } from "./season";

const RUN = RaceCalendarSchema.parse(calendar);
const PART = RaceCalendarSchema.parse(part);
const AFTER = Date.parse("2026-12-25T12:00:00Z");
const line = (round: number, spells = 3): RaceLine => ({
  round, laps: 50, margin: 1.234, fact: `Round ${round}'s fact.`,
  led: Array.from({ length: spells }, (_, i) => ({ last: "Ames", team: "ferrari", from: 1 + i * 10, to: (i + 1) * 10 })),
});
const LINES = RUN.map((r) => line(r.round));
const race = (round: number, name: string, location: string, country: string): RaceCalendarItem => ({
  ...RUN[0], round, name, circuit: { ...RUN[0].circuit, location, country }, winner: null,
});

describe("labelOf", () => {
  it("tells every 2026 race from the others", () => {
    const labels = RUN.map((r) => labelOf(r, RUN));
    expect(labels).toEqual([
      "Australia", "China", "Japan", "Miami", "Canada", "Monaco", "Barcelona", "Austria", "Britain", "Belgium", "Hungary", "Netherlands", "Italy",
      "Madrid", "Azerbaijan", "Malaysia", "Singapore", "Austin", "Mexico", "Brazil", "Las Vegas", "Qatar", "Abu Dhabi",
    ]);
  });

  it("takes the race's own name for two races at one circuit, and the city for two in one country", () => {
    const season = [
      race(1, "British Grand Prix", "Silverstone", "UK"), race(2, "70th Anniversary Grand Prix", "Silverstone", "UK"),
      race(3, "Italian Grand Prix", "Monza", "Italy"), race(4, "Tuscan Grand Prix", "Mugello", "Italy"),
      race(5, "São Paulo Grand Prix", "São Paulo", "Brazil"), race(6, "Mexico City Grand Prix", "Mexico City", "Mexico"),
    ];
    expect(season.map((r) => labelOf(r, season))).toEqual(["British", "70th Anniversary", "Monza", "Mugello", "São Paulo", "Mexico"]);
  });
});

describe("seasonOf", () => {
  it("tells a race that was run from its result and its laps", () => {
    const season = seasonOf(RUN, LINES, AFTER);
    expect(season[12]).toMatchObject({ state: "run", day: "Sep 6", place: "Monza, Italy", headline: "Antonelli won from 19th.", fact: "Round 13's fact." });
    expect(season[0].headline).toBe("Russell won from pole.");
    expect(season[5].place).toBe("Monte Carlo, Monaco");
    // Las Vegas ran on its Saturday, though its start is a Sunday in UTC
    expect(season[20].day).toBe("Nov 21");
  });

  it("says a race's laps aren't in, or didn't load", () => {
    expect(seasonOf(RUN, LINES.slice(0, 22), AFTER)[22]).toMatchObject({ line: null, fact: "Its laps aren't in yet, so the line runs straight through." });
    expect(seasonOf(RUN, "failed", AFTER)[22].fact).toBe("Its laps didn't load, so the line runs straight through.");
    expect(seasonOf(RUN, "loading", AFTER)[22].fact).toBe("");
  });

  it("says when a race is still to come, and which one is next", () => {
    const before = seasonOf(PART, LINES, Date.parse("2026-11-25T18:00:00Z"));
    expect(before[21]).toMatchObject({ state: "ahead", line: null, headline: "Lusail, Nov 29." });
    expect(before[21].fact).toMatch(/^The next race\./);
    expect(before[22]).toMatchObject({ state: "ahead", headline: "Abu Dhabi, Dec 6." });
    expect(before[22].fact).toMatch(/^Still to come\./);
  });

  it("waits for the result from the start on, and never draws laps before it", () => {
    const after = seasonOf(PART, LINES, Date.parse("2026-12-06T13:00:00Z"));
    expect(after[22]).toMatchObject({ state: "waiting", line: null, headline: "The result isn't in yet." });
  });

  it("holds a winner with no start recorded, one from the pit lane, and a race with no day yet", () => {
    const winner = { ...RUN[0].winner!, grid: null };
    const odd = [{ ...RUN[0], winner }, { ...RUN[1], winner: { ...winner, grid: 0 } }, { ...race(3, "New Grand Prix", "Kigali", "Rwanda"), date: null, local_date: null }];
    expect(seasonOf(odd, [], AFTER).map((r) => r.headline)).toEqual(["Russell won.", "Russell won from the pit lane.", "Kigali is still to come."]);
  });
});

describe("atRest", () => {
  it("counts the races and the changes of leader, and says who won most", () => {
    expect(atRest(seasonOf(RUN, LINES, AFTER), LINES)).toEqual({ 
      title: ["23 races.", "46 lead changes."],
      under: ["One loop means one lead change.", "Antonelli won 10, the most."],
      loops: true,
    });
  });

  it("says how far a season has got, and which race is next", () => {
    const now = Date.parse("2026-11-25T18:00:00Z");
    const { title, under } = atRest(seasonOf(PART, LINES, now), LINES);
    expect(title).toEqual(["21 races run,", "2 to go."]);
    expect(under).toEqual(["One loop means one lead change.", expect.stringMatching(/^Antonelli won \d+, the most\.$/), "Next: Qatar, Nov 29."]);
    const none = seasonOf(PART.map((r) => ({ ...r, winner: null })), [], Date.parse("2026-01-01T00:00:00Z"));
    expect(atRest(none, [])).toEqual({ title: ["23 races", "to come."], under: ["First: Australia, Mar 8.", "The line is inked in as they're run."], loops: false });
  });

  it("never counts a race that's over as still to go, though its result isn't in", () => {
    const rest = (now: string) => atRest(seasonOf(PART, LINES, Date.parse(now)), LINES);
    // Qatar's evening, then the last race's
    expect(rest("2026-11-29T20:00:00Z").title).toEqual(["22 races run,", "1 to go."]);
    expect(rest("2026-11-29T20:00:00Z").under.slice(-2)).toEqual(["Qatar's result isn't in yet.", "Next: Abu Dhabi, Dec 6."]);
    expect(rest("2026-12-06T20:00:00Z").title).toEqual(["23 races run,", "2 results to come."]);
    expect(rest("2026-12-06T20:00:00Z").under.join(" ")).not.toMatch(/Next|isn't in/);
    const opener = PART.map((r) => ({ ...r, winner: null }));
    expect(atRest(seasonOf(opener, [], Date.parse("2026-03-08T12:00:00Z")), []).title).toEqual(["1 race run,", "22 to go."]);
    expect(atRest(seasonOf(opener, [], Date.parse("2026-03-15T12:00:00Z")), []).under[0]).toBe("2 results aren't in yet.");
  });

  it("counts no changes it doesn't know", () => {
    expect(atRest(seasonOf(RUN, "failed", AFTER), "failed")).toEqual({ title: ["23 races.", ""], under: ["How the lead changed didn't load.", "Antonelli won 10, the most."], loops: false });
  });

  it("never gives a total that leaves out a race whose laps aren't in, and says which", () => {
    const without = LINES.filter((l) => l.round !== RUN[RUN.length - 1].round);
    expect(atRest(seasonOf(RUN, without, AFTER), without)).toEqual({
      title: ["23 races.", ""],
      under: ["One loop means one lead change.", "Abu Dhabi's laps aren't in yet.", "Antonelli won 10, the most."],
      loops: true,
    });
    const two = without.slice(0, -1);
    expect(atRest(seasonOf(RUN, two, AFTER), two).under[1]).toBe("2 races' laps aren't in yet.");
  });

  it("names two who won as often, and nobody when three did", () => {
    const wins = (...names: string[]) => atRest(seasonOf(names.map((surname, i) => ({ ...RUN[i], winner: { ...RUN[i].winner!, forename: "", surname } })), LINES, AFTER), LINES).under.slice(1).join();
    expect(wins("Ames", "Bell", "Ames", "Bell")).toBe("Ames and Bell won 2 each.");
    expect(wins("Ames", "Bell", "Cole", "Ames", "Bell", "Cole")).toBe("");
    expect(wins("Ames", "Bell")).toBe("");
  });
});

describe("shortDay", () => {
  it("writes a day as the list does", () => {
    expect([shortDay("2026-09-06"), shortDay("2026-12-13"), shortDay(null), shortDay("soon")]).toEqual(["Sep 6", "Dec 13", "Date to come", "Date to come"]);
  });
});
