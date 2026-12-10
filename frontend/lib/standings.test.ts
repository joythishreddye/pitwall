import { describe, expect, it } from "vitest";
import { pointsAxis, standingsSubtitle } from "./standings";

const winner = { surname: "Verstappen", forename: "Max", constructor_ref: "red_bull", constructor_name: "Red Bull" };

/** A season's calendar of `rounds` races, the first `won` of them with a winner. */
function calendar(rounds: number, won: number) {
  return Array.from({ length: rounds }, (_, i) => ({ round: i + 1, winner: i < won ? winner : null }));
}

/** A table after `round`, with `wins` Grand Prix wins between its drivers. */
function table(round: number, wins = round) {
  return { round, driver_standings: [{ wins }, { wins: 0 }] };
}

describe("standingsSubtitle", () => {
  it("says final once the table reaches the season's last round and every race has a winner", () => {
    expect(standingsSubtitle(table(23), calendar(23, 23), 2026)).toBe("Final standings · 2026 season");
  });

  it("says the round while races are still to run", () => {
    expect(standingsSubtitle(table(21), calendar(23, 21), 2026)).toBe("Round 21 · 2026 season");
  });

  it("says the round when a race on the calendar has no winner yet, even at the last round", () => {
    // the finale's standings are in, but an earlier race's result isn't
    expect(standingsSubtitle(table(23), calendar(23, 22), 2026)).toBe("Round 23 · 2026 season");
  });

  it("says the round for a table stored after the finale's sprint, before its Grand Prix", () => {
    // Jolpica's wins count Grands Prix only, so the table has fewer wins than its round (holdsGrandPrix)
    expect(standingsSubtitle(table(23, 22), calendar(23, 23), 2026)).toBe("Round 23 · 2026 season");
  });

  it("says the round until the calendar is in, so it claims nothing the data doesn't show", () => {
    expect(standingsSubtitle(table(23), [], 2026)).toBe("Round 23 · 2026 season");
  });

  it("reads the last round from the calendar, in any order", () => {
    const shuffled = [...calendar(24, 24)].reverse();
    expect(standingsSubtitle(table(24), shuffled, 2025)).toBe("Final standings · 2025 season");
    expect(standingsSubtitle(table(23), shuffled, 2025)).toBe("Round 23 · 2025 season");
  });
});

describe("pointsAxis", () => {
  it("steps in round numbers up past the most points", () => {
    expect(pointsAxis(445)).toEqual({ max: 500, ticks: [100, 200, 300, 400, 500] });
    expect(pointsAxis(737)).toEqual({ max: 800, ticks: [200, 400, 600, 800] });
    expect(pointsAxis(101)).toEqual({ max: 150, ticks: [50, 100, 150] });
    // A total on a step ends there
    expect(pointsAxis(100)).toEqual({ max: 100, ticks: [20, 40, 60, 80, 100] });
  });

  it("keeps whole steps early in a season, and an axis with no points yet", () => {
    expect(pointsAxis(25)).toEqual({ max: 25, ticks: [5, 10, 15, 20, 25] });
    expect(pointsAxis(12.5)).toEqual({ max: 15, ticks: [5, 10, 15] });
    expect(pointsAxis(1)).toEqual({ max: 1, ticks: [1] });
    expect(pointsAxis(0)).toEqual({ max: 1, ticks: [1] });
  });
});
