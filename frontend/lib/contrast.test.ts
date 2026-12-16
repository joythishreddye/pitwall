import { describe, expect, it } from "vitest";
import { contrastRatio } from "./contrast";

describe("contrastRatio", () => {
  it("runs from 1 for one colour to 21 for black on white, either way round", () => {
    expect(contrastRatio("#ffffff", "#FFFFFF")).toBe(1);
    expect(contrastRatio("#000000", "#ffffff")).toBe(21);
    expect(contrastRatio("#ffffff", "#000000")).toBe(21);
  });

  it("matches WCAG's worked values", () => {
    // #767676 on white is the classic 4.54:1, just over AA
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    // Red Bull's blue on the ask box's ink: under 4.5 (DESIGN.md: only as large text)
    expect(contrastRatio("#3671C6", "#15171B")).toBeLessThan(4.5);
  });

  it("can't read anything but #rrggbb, so a check on it fails", () => {
    for (const c of ["var(--color-map-ink)", "#fff", "rgb(0, 0, 0)", ""]) {
      expect(contrastRatio(c, "#ffffff") >= 4.5).toBe(false);
    }
  });
});
