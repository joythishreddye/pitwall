import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RaceCalendarSchema } from "@/lib/schemas/races";
import { SeasonTableSchema, type SeasonTable } from "@/lib/schemas/season-table";
import { seasonOf, type Season } from "@/lib/standings/season";
import { aheadFrom, driverWords, offersOf, pairWords, racersOf, tipOf, truthOf, verdictOf, type Racer, type Two, type Words } from "./words";

const read = (file: string): unknown => JSON.parse(readFileSync(`e2e/fixtures/api/${file}.json`, "utf8"));
const tableOf = (name: string) => SeasonTableSchema.parse(read(`standings-${name}`));
const calendarOf = (name: string) => RaceCalendarSchema.parse(read(`seasons-${name}`));
const AFTER = Date.parse("2026-12-26T12:00:00Z");
/** Between Las Vegas and Qatar */
const PART_WAY = Date.parse("2026-11-25T18:00:00Z");
const YEARS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];

interface Weighed {
  season: Season;
  racers: Racer[];
  of: (last: string) => Racer;
}

function weighed(table: SeasonTable, calendar: string, now: number): Weighed {
  // Nobody has won a race the standings don't have yet
  const last = table.rounds.at(-1) ?? 0;
  const races = calendarOf(calendar).map((r) => (r.round > last ? { ...r, winner: null } : r));
  const season = seasonOf(table, races, now);
  if (!season) throw new Error(`no ${table.season}`);
  const racers = racersOf(season);
  const of = (last: string) => {
    const racer = racers.find((r) => r.driver.last === last);
    if (!racer) throw new Error(`no ${last} in ${table.season}`);
    return racer;
  };
  return { season, racers, of };
}
const whole = (year: number) =>
  year === 2026 ? weighed(tableOf("2026-table-final"), "2026-races-final", AFTER) : weighed(tableOf(`${year}-table`), `${year}-races`, AFTER);
/** 2026 with two races to go */
const partRun = () => weighed(tableOf("2026-table"), "2026-races", PART_WAY);
/** 2026 with one driver's season changed */
const changed = (ref: string, to: (d: SeasonTable["drivers"][number]) => Partial<SeasonTable["drivers"][number]>) => {
  const table = tableOf("2026-table-final");
  return weighed({ ...table, drivers: table.drivers.map((d) => (d.ref === ref ? { ...d, ...to(d) } : d)) }, "2026-races-final", AFTER);
};

/** 2026 after its first race, with this many of the next ones run and no result in yet */
const oneRace = (due = 0) => {
  const { drivers, teams, ...table } = tableOf("2026-table-final");
  const first = drivers
    .filter((d) => d.places[0] !== null)
    .sort((a, b) => Number(a.places[0]) - Number(b.places[0]))
    .map((d, i) => ({ ...d, after: d.after.slice(0, 1), places: d.places.slice(0, 1), results: d.results.slice(0, 1), points: d.after[0] ?? 0, position: i + 1, wins: Number(d.results[0] === "1") }));
  const now = Date.parse(`${calendarOf("2026-races-final").filter((r) => r.round <= 1 + due).at(-1)?.date}T23:00:00Z`);
  const some = teams.map((t) => ({ ...t, after: t.after.slice(0, 1), points: t.after[0] ?? 0 }));
  return weighed({ ...table, rounds: table.rounds.slice(0, 1), drivers: first, teams: some }, "2026-races-final", now);
};

const lines = ({ over, big, under, last }: Words) => [over, big, under, last];

/** Every pair the scales can be asked for next: each driver against the one behind him, both ways round, and the first against the last. */
const pairsOf = (racers: Racer[]): [Racer, Racer][] => [
  ...racers.slice(1).flatMap((b, i): [Racer, Racer][] => [
    [racers[i], b],
    [b, racers[i]],
  ]),
  [racers[0], racers[racers.length - 1]],
];

describe("every season", () => {
  const sound = (words: string) => {
    expect(words).toMatch(/^\S.*\S$/);
    expect(words).not.toMatch(/undefined|null|NaN|Infinity| {2}|\.\.| [.,]/);
  };

  it.each(YEARS)("says a full sentence of any two of %i, after any race", (year) => {
    const { season, racers } = whole(year);
    for (const [a, b] of pairsOf(racers)) {
      const { headline, line } = verdictOf(season, a, b);
      expect(headline).toMatch(/^\S+( \S+)* (beat \S+( \S+)* by [\d.]+|and \S+( \S+)* finished level)\.$/);
      expect(line).toMatch(/\.$/);
      const { race, words } = tipOf(season, a, b);
      expect(race).toBeGreaterThanOrEqual(0);
      expect(race).toBeLessThanOrEqual(season.tables.length);
      [headline, line, words].forEach(sound);
      for (let k = 1; k <= season.tables.length; k++) {
        const told = pairWords(season, a, b, k);
        lines(told).forEach(sound);
        expect(told.under).toMatch(/\.$/);
        expect(told.last).toMatch(/\.$/);
      }
    }
  });

  it.each(YEARS)("says a full sentence of every driver of %i", (year) => {
    const { season, racers } = whole(year);
    for (const racer of racers) {
      const told = driverWords(season, racers, racer);
      lines(told).forEach(sound);
      expect(told.over).toMatch(/^\d+(st|nd|rd|th) · \S/);
      expect(told.under).toMatch(/\.$/);
      expect(told.last).toMatch(/\.$/);
    }
  });

  it.each(YEARS)("weighs everybody of %i as the official table has it", (year) => {
    const { season, racers } = whole(year);
    for (const { driver, after, gains, ended } of racers) {
      expect([after.length, gains.length, ended.length]).toEqual(Array(3).fill(season.tables.length));
      expect(after.at(-1)).toBe(driver.points);
      expect(gains.reduce((sum, n) => sum + n, 0)).toBeCloseTo(driver.points, 6);
      expect(ended.filter((e) => e === "1")).toHaveLength(driver.wins);
    }
  });

  it.each(YEARS)("offers two more pairs of %i, never the one on the scales", (year) => {
    const { racers } = whole(year);
    for (let i = 0; i < racers.length; i++) {
      for (const on of [[i, (i + 1) % racers.length], [(i + 5) % racers.length, i]] as Two[]) {
        const { close, mates } = offersOf(racers, on);
        for (const two of [close, mates]) {
          if (!two) throw new Error(`no offer beside ${on}`);
          expect(two[0]).not.toBe(two[1]);
          expect([...two].sort()).not.toEqual([...on].sort());
        }
        if (close) expect(close[1]).toBe(close[0] + 1);
        if (mates) expect(racers[mates[0]].driver.team).toBe(racers[mates[1]].driver.team);
        if (close && mates) expect([...mates].sort()).not.toEqual([...close].sort());
      }
    }
  });
});

describe("the verdict", () => {
  const told = ({ season, of }: Weighed, a: string, b: string) => {
    const { headline, line } = verdictOf(season, of(a), of(b));
    return `${headline} ${line}`;
  };

  it("says who beat whom, and when it was settled", () => {
    const season = whole(2026);
    expect(told(season, "Antonelli", "Verstappen")).toBe("Antonelli beat Verstappen by 101. Antonelli was ahead of Verstappen after every race.");
    expect(told(season, "Norris", "Hamilton")).toBe(
      "Norris beat Hamilton by 1. Norris was ahead for good after the Abu Dhabi Grand Prix, race 23. Hamilton had been ahead after 21 races.",
    );
    expect(told(whole(2021), "Verstappen", "Hamilton")).toBe(
      "Verstappen beat Hamilton by 8. Verstappen was ahead for good after the Abu Dhabi Grand Prix, race 22. Hamilton had been ahead after 7 races.",
    );
  });

  it("doesn't call it a change of the lead when they were only level before", () => {
    expect(told(whole(2023), "Alonso", "Sainz")).toBe(
      "Alonso beat Sainz by 6. Alonso was never behind Sainz on points, and ahead for good after the Abu Dhabi Grand Prix, race 22.",
    );
  });

  it("is about the one in front, whichever side he hangs on", () => {
    const season = whole(2026);
    expect(told(season, "Verstappen", "Antonelli")).toBe(told(season, "Antonelli", "Verstappen"));
  });

  it("says who leads while there are races to go", () => {
    const season = partRun();
    expect(told(season, "Antonelli", "Verstappen")).toBe("Antonelli leads Verstappen by 98. Antonelli has been ahead of Verstappen after every race. 2 races to go.");
    expect(told(season, "Norris", "Hamilton")).toBe("Hamilton leads Norris by 3. Hamilton has never been behind Norris on points, and has been ahead since the Canadian Grand Prix, race 5. 2 races to go.");
  });

  it("says so when they're level, with or without points", () => {
    expect(told(partRun(), "Russell", "Norris")).toBe("Russell and Norris are level. They are level, with 264 points each. Better finishes put Russell ahead, 4th to 5th. 2 races to go.");
    expect(told(whole(2026), "Ocon", "Alonso")).toBe("Ocon and Alonso finished level. They finished level, with 7 points each. Better finishes put Ocon ahead, 17th to 18th.");
    expect(told(whole(2026), "Hirakawa", "Tsunoda")).toBe("Hirakawa and Tsunoda finished level. They finished level, with 1 point each. Better finishes put Tsunoda ahead, 20th to 21st.");
    expect(told(whole(2026), "Stroll", "Bottas")).toBe("Stroll and Bottas finished level. They finished level, without a point.");
  });
});

describe("a season after its first race", () => {
  it("speaks of one race, not of every one of the 1", () => {
    const { season, racers } = oneRace();
    const [first, second] = racers;
    expect(verdictOf(season, first, second).line).toMatch(/^\S+ was ahead of \S+ after the first race\. 22 races to go\.$/);
    expect(truthOf(season, racers, first)).toBe("Clear in front after the first race.");
    for (const racer of racers) {
      for (const words of [truthOf(season, racers, racer), verdictOf(season, first, racer === first ? second : racer).line]) expect(words).not.toMatch(/\b1 races|all 1\b|of the 1\b|every/);
    }
    const without = racers.find((r) => !r.driver.points && r.ended[0] !== null);
    expect(without && truthOf(season, racers, without)).toMatch(/^Raced once without a point\./);
  });

  it("says a race that's been run is a result to come, as the standings do", () => {
    const { season, racers } = oneRace(1);
    expect(verdictOf(season, racers[0], racers[1]).line).toMatch(/ 1 result to come, 21 races to go\.$/);
  });
});

describe("the two after a race", () => {
  it("starts level, before anybody has a point", () => {
    const { season, of } = whole(2026);
    expect(lines(pairWords(season, of("Antonelli"), of("Verstappen"), 0))).toEqual(["Before the first race", "Level", "Nobody has a point yet.", ""]);
  });

  it("says what they had then, and what the weekend gave each, the left one first", () => {
    const { season, of } = whole(2026);
    expect(lines(pairWords(season, of("Norris"), of("Hamilton"), 9))).toEqual([
      "Round 9 of 23 · Britain · Jul 5",
      "Hamilton by 50",
      "Hamilton 147, Norris 97 so far.",
      "Points from the weekend: Norris 18, Hamilton 22.",
    ]);
  });

  it("drops the 'so far' after the last race that's been run", () => {
    const { season, of } = whole(2026);
    expect(lines(pairWords(season, of("Norris"), of("Hamilton"), 23))).toEqual([
      "Round 23 of 23 · Abu Dhabi · Dec 6",
      "Norris by 1",
      "Norris 284, Hamilton 283.",
      "Points from the weekend: Norris 10, Hamilton 8.",
    ]);
    const now = partRun();
    expect(lines(pairWords(now.season, now.of("Russell"), now.of("Norris"), 21))).toEqual([
      "Round 21 of 23 · Las Vegas · Nov 21",
      "Level",
      "264 points each.",
      "Points from the weekend: Russell 2, Norris 18.",
    ]);
  });
});

describe("one driver", () => {
  const told = ({ season, racers, of }: Weighed, last: string) => lines(driverWords(season, racers, of(last)));

  it("says his place, his team, his points and one true thing", () => {
    const season = whole(2026);
    expect(told(season, "Antonelli")).toEqual(["1st · Mercedes", "Andrea Kimi Antonelli", "442 points, 10 wins.", "Clear in front after 21 of the 23 races."]);
    expect(told(season, "Hamilton")).toEqual([
      "5th · Ferrari",
      "Lewis Hamilton",
      "283 points, 1 win, 159 behind Antonelli.",
      "The win came at the Barcelona Grand Prix, on Jun 14.",
    ]);
    expect(told(season, "Russell").at(-1)).toBe("Clear in front after 2 of the 23 races, and 3rd at the end.");
    // Nobody is anywhere "at the end" while there are races to go
    expect(told(partRun(), "Russell").at(-1)).toMatch(/ now\.$/);
  });

  it("says he's level with the first, not 0 behind him", () => {
    const { season, racers } = whole(2026);
    const [first, second] = racers;
    const level = [{ ...first, driver: { ...first.driver, points: second.driver.points } }, ...racers.slice(1)];
    expect(driverWords(season, level, second).under).toMatch(/^341 points, \d+ wins, level with Antonelli\.$/);
  });

  it("counts only the races he was in, for one who came late", () => {
    const season = whole(2026);
    expect(season.of("Camara").ended.slice(0, 19).every((e) => e === null)).toBe(true);
    expect(told(season, "Camara").at(-1)).toBe("Raced in 4 of the 23. Best finish: 15th, at the Abu Dhabi Grand Prix.");
    expect(told(season, "Stroll").at(-1)).toBe("Raced all 23 without a point. Best finish: 12th, at the Bahrain Grand Prix in Malaysia.");
  });

  it("doesn't count a race he was entered for and didn't start", () => {
    // Bottas in 2026: every race but the one he didn't start
    const { of, season, racers } = whole(2026);
    expect(of("Bottas").ended.filter((e) => e === null)).toHaveLength(1);
    expect(truthOf(season, racers, of("Bottas"))).toMatch(/^Raced 22 of the 23 without a point\./);
  });

  it("claims no best and no worst when a result has no known place", () => {
    const only = (result: string) => {
      const { season, racers, of } = changed("rafael_camara", (d) => ({ results: d.results.map((r, k) => (r === null ? null : k === 22 ? result : "R")) }));
      return truthOf(season, racers, of("Camara"));
    };
    expect(only("R")).toBe("Raced in 4 of the 23. Never finished a race.");
    expect(only("15")).toBe("Raced in 4 of the 23. Best finish: 15th, at the Abu Dhabi Grand Prix.");
    expect(only("U")).toBe("Raced in 4 of the 23.");
    // One with points and no win, who'd otherwise be told by his best finish
    const { season, racers, of } = changed("albon", (d) => ({ results: d.results.with(3, "U") }));
    const said = truthOf(season, racers, of("Albon"));
    expect(said).toMatch(/^\S.*\.$/);
    expect(said).not.toMatch(/best|never/i);
  });
});

describe("a weekend whose Grand Prix was never run", () => {
  const table = tableOf("2026-table-final");
  const sprintOnly = weighed({ ...table, drivers: table.drivers.map((d) => ({ ...d, results: d.results.map((r, k) => (k === 1 ? null : r)) })) }, "2026-races-final", AFTER);

  it("has everybody who was there for its sprint, with or without a point", () => {
    const { of } = sprintOnly;
    expect(of("Bottas").there[1]).toBe(true);
    expect(of("Bottas").gains[1]).toBe(0);
    expect(of("Tsunoda").there[1]).toBe(false);
  });

  it("isn't a race anybody missed", () => {
    const { season, racers, of } = sprintOnly;
    expect(truthOf(season, racers, of("Stroll"))).toMatch(/^Raced all 22 without a point\. /);
    expect(truthOf(season, racers, of("Camara"))).toMatch(/^Raced in 4 of the 22\. /);
  });
});

describe("what's offered beside them", () => {
  const names = ({ racers }: Weighed, on: Two) => {
    const { close, mates } = offersOf(racers, on);
    return [close, mates].map((two) => two?.map((i) => racers[i].driver.last));
  };

  it("is the closest two near the front, and the leading one's team-mate", () => {
    const season = whole(2026);
    expect(names(season, [0, 1])).toEqual([["Norris", "Hamilton"], ["Antonelli", "Russell"]]);
    // With those two up, the next closest
    expect(names(season, [3, 4])).toEqual([["Lindblad", "Colapinto"], ["Norris", "Piastri"]]);
    expect(names(season, [4, 3])).toEqual(names(season, [3, 4]));
    expect(names(partRun(), [0, 1])).toEqual([["Russell", "Norris"], ["Antonelli", "Russell"]]);
  });

  it("doesn't offer two close team-mates twice", () => {
    // Piastri half a point behind Norris, who's on the scales
    const table = tableOf("2026-table-final");
    const drivers = table.drivers
      .map((d) => (d.ref === "piastri" ? { ...d, points: 283.5, after: [...d.after.slice(0, -1), 283.5] } : d))
      .sort((a, b) => b.points - a.points)
      .map((d, i) => ({ ...d, position: i + 1, places: [...d.places.slice(0, -1), i + 1] }));
    const season = weighed({ ...table, drivers }, "2026-races-final", AFTER);
    const at = (last: string) => season.racers.findIndex((r) => r.driver.last === last);
    const [close, mates] = names(season, [at("Verstappen"), at("Norris")]);
    expect(close).toEqual(["Norris", "Piastri"]);
    expect(mates).toEqual(["Verstappen", "Hadjar"]);
    expect(names(season, [at("Norris"), at("Hamilton")])).toEqual([["Norris", "Piastri"], ["Antonelli", "Russell"]]);
  });

  it("is a pair who shared a team at some race, not two who were in its car at different times", () => {
    // Each of them had the other's car, while he was out or in another team's
    const never: Record<number, string[]> = {
      2020: ["Aitken, Russell", "Fittipaldi, Grosjean"],
      2021: ["Kubica, Räikkönen"],
      2022: ["Hülkenberg, Vettel", "Albon, de Vries"],
      2026: ["Lawson, Tsunoda"],
    };
    for (const [year, pairs] of Object.entries(never)) {
      const season = whole(Number(year));
      const all = season.racers.flatMap((_, x) => season.racers.flatMap((_, y) => (x === y ? [] : [names(season, [x, y])[1]?.sort((a, b) => a.localeCompare(b)).join(", ")])));
      expect(all.length).toBeGreaterThan(300);
      for (const pair of pairs) expect(all).not.toContain(pair);
    }
    // They did race side by side in 2023
    const { racers } = whole(2023);
    expect(racers.some((_, x) => racers.some((_, y) => x !== y && names(whole(2023), [x, y])[1]?.sort().join(", ") === "Lawson, Tsunoda"))).toBe(true);
  });

  it("is nothing when there's nobody else", () => {
    const { racers } = whole(2026);
    expect(offersOf(racers.slice(0, 2), [0, 1])).toEqual({ close: null, mates: null });
  });
});

describe("the race that settled it", () => {
  const tip = ({ season, of }: Weighed, a: string, b: string) => tipOf(season, of(a), of(b));

  it("is the one after which the winner stayed ahead", () => {
    expect(tip(whole(2026), "Verstappen", "Hamilton")).toEqual({ race: 19, words: "tipped for good" });
    expect(tip(whole(2021), "Hamilton", "Verstappen")).toEqual({ race: 22, words: "tipped for good" });
    expect(tip(partRun(), "Norris", "Hamilton")).toEqual({ race: 5, words: "in front since" });
  });

  it("is the first race for one who was ahead all along, and none for two who are level", () => {
    expect(tip(whole(2026), "Antonelli", "Verstappen")).toEqual({ race: 1, words: "ahead of Verstappen all year" });
    expect(tip(partRun(), "Antonelli", "Verstappen")).toEqual({ race: 1, words: "ahead of Verstappen so far" });
    expect(tip(partRun(), "Russell", "Norris")).toEqual({ race: 0, words: "level so far" });
    expect(tip(whole(2026), "Ocon", "Alonso")).toEqual({ race: 0, words: "level at the end" });
  });

  it("agrees with the points on either side of it", () => {
    for (const year of YEARS) {
      const { racers } = whole(year);
      for (const [a, b] of pairsOf(racers)) {
        const from = aheadFrom(a, b);
        if (!from) {
          expect(a.after.at(-1)).toBeLessThanOrEqual(b.after.at(-1) ?? 0);
          continue;
        }
        for (let k = from - 1; k < a.after.length; k++) expect(a.after[k]).toBeGreaterThan(b.after[k]);
        if (from > 1) expect(a.after[from - 2]).toBeLessThanOrEqual(b.after[from - 2]);
      }
    }
  });
});
