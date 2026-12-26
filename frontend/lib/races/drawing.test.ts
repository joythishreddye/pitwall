import { describe, expect, it } from "vitest";
import { rowTime } from "./drawing";

describe("rowTime", () => {
  it("inks a laptop's three rows at 1.3 seconds each, as designed", () => {
    expect(rowTime(3, false)).toBe(1300);
  });
  it("has any number of rows done in 4.7 seconds", () => {
    for (const rows of [1, 2, 3, 4, 5, 6, 7, 8]) {
      for (const phone of [false, true]) expect(rowTime(rows, phone) * rows).toBeLessThanOrEqual(4700.001);
    }
    // A tablet has four, which took 5.2
    expect(rowTime(4, false)).toBe(1175);
  });
});
