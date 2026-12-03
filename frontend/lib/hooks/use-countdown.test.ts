import { describe, expect, it } from "vitest";
import { msToNextTick } from "./use-countdown";

describe("the countdown's ticks", () => {
  it("waits until just past the next whole second to the start", () => {
    // 3 days 21 hours and 250 ms left: the next tick lands 20 ms after the shown seconds change
    expect(msToNextTick(336_600_250)).toBe(270);
    expect(msToNextTick(1_999)).toBe(1_019);
    // On a whole second, the next one is just ahead
    expect(msToNextTick(5_000)).toBe(20);
  });

  it("steps the shown seconds by exactly one each tick, however late the page started", () => {
    for (const start of [336_600_000, 336_600_001, 336_600_999, 61_437]) {
      let left = start;
      let shown = Math.floor(left / 1000);
      for (let i = 0; i < 5 && left > 0; i += 1) {
        left -= msToNextTick(left);
        const next = Math.floor(Math.max(0, left) / 1000);
        expect(shown - next).toBe(1);
        shown = next;
      }
    }
  });
});
