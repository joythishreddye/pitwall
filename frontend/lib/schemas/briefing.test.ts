import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BriefingSchema } from "@/lib/schemas/briefing";

// The saved briefings are the endpoint's own output (backend/scripts/write_briefing_fixtures.py; a backend test
// fails when they drift), so each one parsing here keeps the page's schema in step with the API.
const DIR = fileURLToPath(new URL("../../e2e/fixtures/api/briefing/", import.meta.url));
const examples = readdirSync(DIR).filter((name) => name.endsWith(".json"));
const parse = (file: string) => BriefingSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));

describe("BriefingSchema", () => {
  it("has brief 001's examples to check", () => {
    expect(examples.length).toBe(9);
  });

  it.each(examples)("parses the saved %s", (name) => {
    const result = parse(`${DIR}${name}`);
    expect(result.success, result.success ? "" : JSON.stringify(result.error.issues)).toBe(true);
  });

  it("covers all three views among them", () => {
    const views = new Set(examples.map((name) => parse(`${DIR}${name}`).data?.view));
    expect([...views].sort()).toEqual(["after_race", "off_season", "race_week"]);
  });

  it("parses the fixture API's own answer (the off-season example)", () => {
    const result = parse(fileURLToPath(new URL("../../e2e/fixtures/api/briefing.json", import.meta.url)));
    expect(result.success).toBe(true);
    expect(result.data?.view).toBe("off_season");
  });

  it("refuses a briefing missing its picture", () => {
    const saved = JSON.parse(readFileSync(`${DIR}race-week-qatar.json`, "utf8")) as Record<string, unknown>;
    delete saved.picture;
    expect(BriefingSchema.safeParse(saved).success).toBe(false);
  });
});
