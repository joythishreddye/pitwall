import { describe, expect, it } from "vitest";
import { refetchDelay } from "@/lib/hooks/use-briefing";

const NOW = Date.parse("2026-11-25T19:00:00Z");
const MINUTE = 60_000;
const at = (minutesFromNow: number) => new Date(NOW + minutesFromNow * MINUTE).toISOString();

describe("refetchDelay", () => {
  it("asks again when the clock alone changes the page", () => {
    expect(refetchDelay(at(10), "countdown", NOW)).toBe(10 * MINUTE);
  });

  it("waits at least a minute, even when that moment is sooner or already past", () => {
    expect(refetchDelay(at(0.25), "countdown", NOW)).toBe(MINUTE);
    expect(refetchDelay(at(-5), null, NOW)).toBe(MINUTE);
  });

  it("asks at least hourly, since the data changes without the clock", () => {
    expect(refetchDelay(at(3 * 24 * 60), "countdown", NOW)).toBe(60 * MINUTE);
    expect(refetchDelay(null, null, NOW)).toBe(60 * MINUTE);
  });

  it("asks every 5 minutes while a result is due", () => {
    expect(refetchDelay(at(90), "results_soon", NOW)).toBe(5 * MINUTE);
    expect(refetchDelay(null, "results_soon", NOW)).toBe(5 * MINUTE);
  });

  it("treats an unreadable time as no time", () => {
    expect(refetchDelay("not a time", "countdown", NOW)).toBe(60 * MINUTE);
  });
});
