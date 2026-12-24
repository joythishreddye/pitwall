import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import saved from "@/lib/constants/race-answers.json";
import { savedAnswer } from "./race-answers";
import { mapTracks, trackQuestion } from "./season-map";

describe("savedAnswer", () => {
  const answers = { 2026: { "How did Russell win the Australian Grand Prix from pole?": "He led from the start." } };

  it("finds a track's question in its own season", () => {
    const question = "How did Russell win the Australian Grand Prix from pole?";
    expect(savedAnswer(answers, 2026, question)).toBe("He led from the start.");
    expect(savedAnswer(answers, 2025, question)).toBeNull();
  });

  it("has nothing for a result that has changed, a typed question, or before the answers load", () => {
    expect(savedAnswer(answers, 2026, "How did Russell win the Australian Grand Prix from second?")).toBeNull();
    expect(savedAnswer(answers, 2026, "toString")).toBeNull();
    expect(savedAnswer(null, 2026, "How did Russell win the Australian Grand Prix from pole?")).toBeNull();
    expect(savedAnswer(answers, null, "How did Russell win the Australian Grand Prix from pole?")).toBeNull();
  });
});

describe("the saved answers", () => {
  it("answer every question the 2026 season's tracks ask, and no other", () => {
    const file = join(process.cwd(), "e2e/fixtures/api/seasons-2026-races-final.json");
    const tracks = mapTracks(JSON.parse(readFileSync(file, "utf8")));
    expect(tracks).toHaveLength(23);
    expect(Object.keys(saved["2026"])).toEqual(tracks.map((track) => trackQuestion(track)));
  });

  it("are short enough to read at a glance, with no dash or list", () => {
    for (const answer of Object.values(saved["2026"])) {
      expect(answer.length).toBeLessThan(330);
      expect(answer).not.toMatch(/[–—*•\n]/);
    }
  });
});
