import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RaceDetailSchema } from "@/lib/schemas/races";
import { raceCard } from "./card";

const monza = RaceDetailSchema.parse(JSON.parse(readFileSync("e2e/fixtures/api/races-186.json", "utf8")));

describe("raceCard", () => {
  it("names the race and its winner, and offers the laps it has", () => {
    expect(raceCard(monza)).toEqual({
      title: "Italian Grand Prix 2026",
      description: "Andrea Kimi Antonelli won the 2026 Italian Grand Prix. See the race lap by lap, and ask an AI race engineer how it was won.",
      picture: { width: 1200, height: 630, type: "image/png", alt: "Andrea Kimi Antonelli won the 2026 Italian Grand Prix: the race drawn across a chequered flag" },
    });
  });

  it("promises no laps for a race without a lap file", () => {
    expect(raceCard({ ...monza, season: 1990 }).description).toBe("Andrea Kimi Antonelli won the 1990 Italian Grand Prix. See the full result, and ask an AI race engineer how it was won.");
  });

  it("promises no result for a race that hasn't run, and no picture of one", () => {
    const { description, picture } = raceCard({ ...monza, results: [] });
    expect(description).toBe("The 2026 Italian Grand Prix has no result yet. It goes up here after the finish.");
    expect(picture).toBeNull();
  });
});
