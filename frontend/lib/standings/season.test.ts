import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RaceCalendarSchema } from "@/lib/schemas/races";
import { SeasonTableSchema, type SeasonTable } from "@/lib/schemas/season-table";
import { count, factOf, seasonOf, shortTeam, teamName, type Season } from "./season";

const read = (file: string): unknown => JSON.parse(readFileSync(`e2e/fixtures/api/${file}.json`, "utf8"));
const tableOf = (name: string) => SeasonTableSchema.parse(read(`standings-${name}-table`));
const calendarOf = (name: string) => RaceCalendarSchema.parse(read(`seasons-${name}-races`));

function whole(year: number): Season {
  const season =
    year === 2026
      ? seasonOf(SeasonTableSchema.parse(read("standings-2026-table-final")), RaceCalendarSchema.parse(read("seasons-2026-races-final")), AFTER)
      : seasonOf(tableOf(String(year)), calendarOf(String(year)), AFTER);
  if (!season) throw new Error(`no ${year}`);
  return season;
}
const AFTER = Date.parse("2026-12-26T12:00:00Z");
/** Between Las Vegas and Qatar */
const PART_WAY = Date.parse("2026-11-25T18:00:00Z");
const YEARS = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026];
/** The race in a city, counted from 0 */
const at = (season: Season, city: string) => season.races.findIndex((r) => r.city === city);

describe("seasonOf", () => {
  it.each(YEARS)("puts everyone in the official order after every race of %i, with the official points", (year) => {
    const season = whole(year);
    const table = year === 2026 ? SeasonTableSchema.parse(read("standings-2026-table-final")) : tableOf(String(year));
    expect(season.tables).toHaveLength(season.races.length);
    season.tables.forEach(({ order }, k) => {
      expect(order).toHaveLength(table.drivers.length);
      const ranked = order.filter((s) => s.place !== null);
      expect(ranked.map((s) => s.place)).toEqual(ranked.map((_, i) => i + 1));
      // Nobody waits above somebody in the table, and points never go up on the way down
      expect(order.slice(0, ranked.length)).toEqual(ranked);
      for (let i = 1; i < order.length; i++) expect(order[i].points).toBeLessThanOrEqual(order[i - 1].points);
      for (const s of order) {
        const row = table.drivers.find((d) => d.ref === s.driver.ref);
        expect(s.points).toBe(row?.after[k] ?? 0);
      }
    });
  });

  it.each(YEARS)("adds the weekends of %i up to each driver's and each team's points, and the boxes to their wins", (year) => {
    const { drivers, teams, tables } = whole(year);
    for (const it of [...drivers, ...teams]) {
      const from = year === 2018 && it.ref === "force_india" ? 12 : 0;
      expect(it.weekends.slice(from).reduce((sum, w) => sum + (w.points ?? 0), 0)).toBeCloseTo(it.points, 6);
      expect(it.weekends.filter((w) => w.won)).toHaveLength(it.wins);
    }
    for (const s of tables[tables.length - 1].order) expect(s.wins).toBe(s.driver.wins);
  });

  it("counts a sprint weekend for whoever didn't start its Grand Prix: each of them raced the sprint", () => {
    // His place in that sprint, from Jolpica's sprint results. A new one is looked up there before it's added here
    const sprints: Record<string, string> = {
      "2021 14 tsunoda": "16",
      "2023 17 sainz": "6",
      "2023 20 leclerc": "5",
      "2024 21 albon": "10",
      "2024 21 stroll": "19",
      "2026 2 albon": "16",
      "2026 2 bortoleto": "13",
      "2026 2 norris": "4",
      "2026 2 piastri": "6",
      "2026 5 arvid_lindblad": "8",
    };
    const found = YEARS.flatMap((year) => {
      const { drivers, rounds, sprints } = year === 2026 ? SeasonTableSchema.parse(read("standings-2026-table-final")) : tableOf(String(year));
      return drivers.flatMap((d) => rounds.filter((round, k) => d.results[k] === "W" && sprints.includes(round)).map((round) => `${year} ${round} ${d.ref}`));
    });
    expect(found.sort()).toEqual(Object.keys(sprints));
  });

  it("tells a race he had no part in from one that gave him nothing", () => {
    const season = whole(2026);
    const weekends = (last: string) => season.drivers.find((d) => d.last === last)?.weekends.map((w) => w.points) ?? [];
    // Piastri didn't start in Melbourne; Verstappen raced in Shanghai for nothing
    expect(weekends("Piastri")[0]).toBeNull();
    expect(weekends("Verstappen")[1]).toBe(0);
    expect(weekends("Camara").slice(0, 19).every((p) => p === null)).toBe(true);
  });

  it("tells a weekend he raced only the sprint of from one he missed", () => {
    // Both raced São Paulo's sprint for nothing and didn't start its Grand Prix; Gasly didn't start at Silverstone, which had none
    const season = whole(2024);
    const [brazil, britain] = [at(season, "São Paulo"), at(season, "Silverstone")];
    const weekend = (last: string, k: number) => season.drivers.find((d) => d.last === last)?.weekends[k].points;
    expect([weekend("Stroll", brazil), weekend("Albon", brazil), weekend("Gasly", britain)]).toEqual([0, 0, null]);
    expect([season.races[brazil].sprint, season.races[britain].sprint]).toEqual([true, false]);
  });

  it("gives a driver the team he had then", () => {
    const season = whole(2019);
    const team = (k: number) => season.tables[k].order.find((s) => s.driver.last === "Gasly")?.team;
    expect([team(0), team(11), team(12), team(20)]).toEqual(["red_bull", "red_bull", "toro_rosso", "toro_rosso"]);
  });

  it("runs as far as the standings do, and says how many races are left", () => {
    const season = seasonOf(tableOf("2026"), calendarOf("2026"), PART_WAY);
    expect(season?.over).toBe(false);
    expect([season?.races.length, season?.tables.length]).toEqual([23, 21]);
    const last = season?.tables.at(-1);
    expect(last?.headline).toEqual(["Antonelli leads", "by 98 points."]);
    expect(last?.line).toBe("Verstappen won in Las Vegas and took 25 points from the weekend. 2 races to go.");
    expect(season?.races.slice(-2).map((r) => r.winner)).toEqual([null, null]);
  });

  it("keeps a sprint's points on their own weekend when its Grand Prix was never run", () => {
    // Shanghai, 2026's second weekend, as if only its sprint had been
    const table = SeasonTableSchema.parse(read("standings-2026-table-final"));
    const drivers = table.drivers.map((d) => ({ ...d, results: d.results.map((r, k) => (k === 1 ? null : r)) }));
    const season = seasonOf({ ...table, drivers }, RaceCalendarSchema.parse(read("seasons-2026-races-final")), AFTER);
    const russell = season?.drivers.find((d) => d.last === "Russell");
    expect(season?.races).toHaveLength(23);
    expect(season?.races[1]).toMatchObject({ city: "Shanghai", state: "in", winner: null });
    expect(russell?.weekends[1]).toEqual({ points: whole(2026).drivers.find((d) => d.last === "Russell")?.weekends[1].points, won: false });
    expect(season?.drivers.find((d) => d.last === "Verstappen")?.weekends[1]).toEqual({ points: 0, won: false });
    expect(season?.drivers.find((d) => d.last === "Camara")?.weekends[1]).toEqual({ points: null, won: false });
    expect(season?.tables[1].line).toBe("After Shanghai, Russell had 51 points.");
  });

  it("ends on a last weekend whose Grand Prix was never run", () => {
    // Abu Dhabi, as if a sprint there had been 2026's last race
    const table = SeasonTableSchema.parse(read("standings-2026-table-final"));
    const drivers = table.drivers.map((d) => ({ ...d, results: d.results.with(-1, null) }));
    const season = seasonOf({ ...table, drivers }, RaceCalendarSchema.parse(read("seasons-2026-races-final")), AFTER);
    expect(season).toMatchObject({ over: true });
    expect(season?.races.at(-1)).toMatchObject({ city: "Abu Dhabi", state: "in", winner: null });
    expect(season?.tables.at(-1)).toMatchObject({ headline: ["Antonelli won", "by 101 points."], line: "Antonelli took the lead from Russell in Suzuka and kept it." });
    expect(season && factOf(season, "russell", 22)).toMatch(/\.$/);
  });

  it("is nothing without standings", () => {
    const empty: SeasonTable = { season: 2027, rounds: [], sprints: [], drivers: [], teams: [] };
    expect(seasonOf(empty, calendarOf("2026"), AFTER)).toBeNull();
  });

  it("is nothing when the calendar doesn't have every race of the standings", () => {
    const calendar = calendarOf("2026");
    expect(seasonOf(tableOf("2026"), [], AFTER)).toBeNull();
    expect(seasonOf(tableOf("2026"), calendar.filter((r) => r.round !== 9), AFTER)).toBeNull();
    // One still to come can be missing
    expect(seasonOf(tableOf("2026"), calendar.filter((r) => r.round !== 23), PART_WAY)?.tables[20].line).toMatch(/ 1 race to go\.$/);
  });

  it("tells a race that has been run from one that hasn't, before its result is in", () => {
    const line = (now: string) => seasonOf(tableOf("2026"), calendarOf("2026"), Date.parse(now))?.tables[20].line;
    expect(line("2026-11-29T20:00:00Z")).toMatch(/ 1 result to come, 1 race to go\.$/);
    expect(line("2026-12-08T00:00:00Z")).toMatch(/ 2 results to come\.$/);
    const states = (now: string) => seasonOf(tableOf("2026"), calendarOf("2026"), Date.parse(now))?.races.slice(-3).map((r) => r.state);
    expect(states("2026-11-29T20:00:00Z")).toEqual(["in", "due", "ahead"]);
  });

  it("tells a race whose winner is known from one without a result, before its points are in", () => {
    const calendar = RaceCalendarSchema.parse(read("seasons-2026-races-final"));
    const part = calendar.map((r) => (r.round === 23 ? { ...r, winner: null } : r));
    const season = seasonOf(tableOf("2026"), part, Date.parse("2026-11-30T12:00:00Z"));
    expect(season?.races.slice(-3).map((r) => [r.state, r.winner])).toEqual([["in", "Verstappen"], ["won", part[21].winner?.surname], ["ahead", null]]);
    expect(season?.tables[20].line).toMatch(/ 1 race to count, 1 race to go\.$/);
    expect(seasonOf(tableOf("2026"), calendar, AFTER)?.tables[20].line).toMatch(/ 2 races to count\.$/);
  });

  it("leaves a team that came late no part in the weekends before it", () => {
    const table = tableOf("2025");
    const teams = table.teams.map((t, i) => (i === 9 ? { ...t, after: t.after.map((p, k) => (k < 2 ? null : p)) } : t));
    const late = seasonOf({ ...table, teams }, calendarOf("2025"), AFTER)?.teams[9];
    expect(late?.weekends.slice(0, 2).map((w) => w.points)).toEqual([null, null]);
    expect(late?.weekends.slice(2).every((w) => w.points !== null)).toBe(true);
  });

  it("starts a team that was sold again from none", () => {
    // Force India's 59 points stayed behind at Spa, where its new owners' team began
    const team = whole(2018).teams.find((t) => t.ref === "force_india");
    expect([team?.place, team?.points]).toEqual([7, 52]);
    const { weekends = [] } = team ?? {};
    expect(weekends.slice(0, 12).reduce((sum, w) => sum + (w.points ?? 0), 0)).toBe(59);
    expect(weekends[12].points).toBe(18);
  });

  it("gives a team that lost points to the stewards what its drivers took that weekend", () => {
    const table = tableOf("2025");
    const before = whole(2025).teams[0].weekends[5].points;
    const teams = table.teams.map((t, i) => (i ? t : { ...t, after: t.after.map((p, k) => (k < 5 || p === null ? p : p - 60)) }));
    const fined = seasonOf({ ...table, teams }, calendarOf("2025"), AFTER)?.teams[0];
    expect(before).toBeGreaterThan(0);
    expect(fined?.weekends[5].points).toBe(before);
  });
});

describe("the words", () => {
  const told = (year: number, k?: number) => {
    const { tables } = whole(year);
    const { headline, line } = tables[k ?? tables.length - 1];
    return `${headline.join(" ")} ${line}`;
  };

  it("says how a finished season was won", () => {
    expect(told(2026)).toBe("Antonelli won by 101 points. Antonelli took the lead from Russell in Suzuka and kept it.");
    expect(told(2021)).toBe("Verstappen won by 8 points. Verstappen and Hamilton went into Abu Dhabi level on points.");
    expect(told(2023)).toBe("Verstappen won by 290 points. Verstappen led after all 22 race weekends and won 19 races.");
  });

  it("says what a race did to the championship", () => {
    const season = whole(2026);
    expect(told(2026, 0)).toBe("Russell led by 7 points. Russell won in Melbourne and took 25 points from the weekend.");
    expect(told(2026, at(season, "Suzuka"))).toContain("Antonelli passed Russell in the standings after Suzuka.");
  });

  it("says so when the first two are level", () => {
    const season = whole(2021);
    const jeddah = season.tables[season.tables.length - 2];
    expect(jeddah.headline).toEqual(["The leaders", "were level on points."]);
  });

  it.each(YEARS)("never leaves a gap or an undefined in %i", (year) => {
    const season = whole(year);
    season.tables.forEach(({ headline, line, order }, k) => {
      const facts = order.map((s) => factOf(season, s.driver.ref, k));
      for (const words of [headline.join(" "), line, ...facts]) {
        expect(words).toMatch(/^\S.*[.]$/);
        expect(words).not.toMatch(/undefined|null|NaN|Infinity|  /);
      }
    });
  });
});

describe("factOf", () => {
  const fact = (year: number, last: string, city?: string) => {
    const season = whole(year);
    const ref = season.drivers.find((d) => d.last === last)?.ref ?? "";
    return factOf(season, ref, city ? at(season, city) : season.tables.length - 1);
  };

  it("tells a finished season's best", () => {
    expect(fact(2026, "Antonelli")).toBe("Won 5 in a row, from Shanghai to Monte Carlo.");
    expect(fact(2026, "Camara")).toBe("Best finish was 15th in Abu Dhabi.");
  });

  it("counts a best he had more than once, rather than naming one of its races", () => {
    expect(fact(2018, "Bottas")).toBe("Best finish was 2nd, 7 times.");
    expect(fact(2018, "Vettel")).toBe("Best weekend was 25 points, 5 times.");
  });

  it("says which race it was where a year went to one city twice", () => {
    // He missed the 2nd one in Sakhir
    expect(fact(2020, "Hamilton")).toBe("Won 5 in a row, from Nürburg to Sakhir’s 1st race.");
    const { races, tables } = whole(2020);
    const again = races.findLastIndex((r) => r.city === "Sakhir");
    expect(tables[again].line).toContain(" in Sakhir’s 2nd race ");
    expect(races.filter((r) => r.where !== r.city)).toHaveLength(6);
  });

  it("tells one race's, and never a place he didn't finish in", () => {
    expect(fact(2026, "Piastri", "Melbourne")).toBe("Didn’t start in Melbourne.");
    expect(fact(2026, "Piastri", "Monte Carlo")).toBe("4th in Monte Carlo, with 12 points from the weekend.");
    expect(fact(2026, "Camara", "Melbourne")).toMatch(/^First raced this season in /);
    expect(fact(2024, "Stroll", "São Paulo")).toBe("Didn’t start the Grand Prix in São Paulo.");
    expect(fact(2023, "Sainz", "Lusail")).toBe("Didn’t start the Grand Prix in Lusail. Took 3 points from the weekend.");
    // Mexico 2019: called in on lap 48, so he retired
    expect(fact(2019, "Norris", "Mexico City")).toBe("Retired in Mexico City.");
    // Spa 2024: first across the line, then out of the result
    expect(fact(2024, "Russell", "Spa")).toMatch(/^Disqualified in Spa/);
  });

  it("says only that he raced when his result has no place in it", () => {
    const table = tableOf("2026");
    const drivers = table.drivers.map((d) => (d.ref === "norris" ? { ...d, results: d.results.with(3, "U") } : d));
    const season = seasonOf({ ...table, drivers }, calendarOf("2026"), PART_WAY);
    if (!season) throw new Error("no season");
    expect(factOf(season, "norris", 3)).toMatch(/^Raced in Miami/);
  });

  it("claims no best and no worst for a season with a result it doesn't know", () => {
    const table = SeasonTableSchema.parse(read("standings-2026-table-final"));
    const told = (result: string) => {
      const none = table.rounds.map(() => 0);
      const drivers = table.drivers.map((d) =>
        d.ref === "rafael_camara" ? { ...d, points: 0, after: none, results: d.results.map((r, k) => (r === null ? null : k === 22 ? result : "R")) } : d,
      );
      const season = seasonOf({ ...table, drivers }, RaceCalendarSchema.parse(read("seasons-2026-races-final")), AFTER);
      return season && factOf(season, "rafael_camara", 22);
    };
    expect(told("R")).toBe("Never finished a race.");
    expect(told("15")).toBe("Best finish was 15th in Abu Dhabi.");
    expect(told("U")).toBe("Finished the season without a point.");
  });
});

describe("small words", () => {
  it("counts in the singular too, and keeps half points", () => {
    expect([count(1, "point"), count(0, "win"), count(12.5, "point")]).toEqual(["1 point", "0 wins", "12.5 points"]);
  });
  it("drops the part the teams' names share", () => {
    expect([shortTeam("Haas F1 Team"), shortTeam("Ferrari")]).toEqual(["Haas", "Ferrari"]);
  });
  it("writes out a team that isn't in the table", () => {
    expect([teamName(whole(2026), "rb"), teamName(whole(2026), "force_india")]).toEqual(["RB F1 Team", "Force India"]);
  });
});
