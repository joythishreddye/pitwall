import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import { getTeamHexColor } from "@/lib/constants/teams";
import { roundsOf, SEASONS_WITH_LAPS } from "@/lib/race/files";
import type { Replay } from "@/lib/race/laps";
import { raceLine } from "./lines";

const file = (season: number, round: number) =>
  JSON.parse(readFileSync(new URL(`../../public/replays/${season}/${String(round).padStart(2, "0")}.json`, import.meta.url), "utf8")) as Replay;
const RACES = SEASONS_WITH_LAPS.flatMap((season) => roundsOf(season).map((round) => [season, round] as const));

/** Who was first over the line on a lap, straight from the file's lap times: the least time since the start. */
function firstOver(replay: Replay, lap: number): string[] {
  const at = replay.drivers.filter((d) => d.laptimes.length >= lap).map((d) => ({ last: d.last, t: d.laptimes.slice(0, lap).reduce((a, b) => a + b, 0) }));
  const least = Math.min(...at.map((d) => d.t));
  return at.filter((d) => d.t < least + 0.0015).map((d) => d.last);
}

describe("raceLine", () => {
  it("covers every season's races", () => {
    expect(SEASONS_WITH_LAPS).toEqual([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
    expect(RACES.length).toBeGreaterThanOrEqual(196);
  });

  it.each(RACES)("%i, round %i: every lap has its leader, each spell is a change, and its colours are known", (season, round) => {
    const replay = file(season, round);
    const { led, laps, fact, margin } = raceLine(replay);
    expect(led[0].from).toBe(1);
    expect(led[led.length - 1].to).toBe(laps);
    led.slice(1).forEach((spell, i) => {
      expect(spell.from).toBe(led[i].to + 1);
      expect(spell.last).not.toBe(led[i].last);
    });
    for (const { last, team, from, to } of led) {
      expect(getTeamHexColor(team), team).not.toBe("#A3A3A3");
      for (let lap = from; lap <= to; lap++) expect(firstOver(replay, lap), `lap ${lap}`).toContain(last);
    }
    expect(fact).toMatch(/^[^!]{12,110}\.$/);
    expect(fact.split(" ").length).toBeLessThanOrEqual(18);
    // How it was won goes above this line, so it doesn't say so too
    expect(fact).not.toMatch(/ won from | from pole/);
    if (margin !== null) expect(margin).toBeGreaterThan(0);
  });

  it.each(RACES)("%i, round %i: its circuit has a drawing", (season, round) => {
    const { circuit, circuitId } = file(season, round);
    expect(circuitPaths[circuitId]?.d).toMatch(/^m/i);
    // The page finds it by the circuit's name, which is all the API sends
    expect(getCircuitMeta(circuit)?.key).toBe(circuitId);
  });

  it("tells a race by what its laps show", () => {
    const fact = (season: number, round: number) => raceLine(file(season, round)).fact;
    expect(fact(2026, 13)).toBe("Past Russell on lap 50, and 3.857 seconds clear at the flag.");
    expect(fact(2026, 17)).toBe("Verstappen led all 62 laps, with Leclerc 7.335 seconds back at the flag.");
    expect(fact(2026, 20)).toBe("Verstappen came from 21st to finish 2nd.");
    expect(fact(2021, 12)).toBe("Only one lap counted, with Russell 1.995 seconds back.");
  });
});
