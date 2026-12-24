import { describe, expect, it } from "vitest";
import { contrastRatio, liftOn } from "./contrast";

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

describe("liftOn", () => {
  const night = "#0D0F13";
  /** `hex` mixed with white, `step` fiftieths of the way. */
  const whiter = (hex: string, step: number) =>
    `#${[1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16))
      .map((c) => Math.round(c + ((255 - c) * step) / 50).toString(16).padStart(2, "0"))
      .join("")}`;

  it("leaves a colour that already reads as it is", () => {
    expect(liftOn("#27F4D2", night)).toBe("#27F4D2");
    expect(liftOn("#ffffff", night)).toBe("#ffffff");
    // Under the usual 4.5:1, but enough for the ratio asked for
    expect(liftOn("#3671C6", night, 3)).toBe("#3671C6");
  });

  it("mixes in no more white than it takes to read", () => {
    for (const [hex, ratio] of [["#3671C6", 4.5], ["#E8002D", 4.5], ["#000000", 7]] as const) {
      const lifted = liftOn(hex, night, ratio);
      const step = Array.from({ length: 50 }, (_, s) => whiter(hex, s)).indexOf(lifted);
      expect(step, hex).toBeGreaterThan(0);
      expect(contrastRatio(lifted, night)).toBeGreaterThanOrEqual(ratio);
      expect(contrastRatio(whiter(hex, step - 1), night)).toBeLessThan(ratio);
    }
  });

  it("gives back a colour or a ground it can't read", () => {
    for (const c of ["var(--color-team-red-bull)", "#fff", ""]) expect(liftOn(c, night)).toBe(c);
    expect(liftOn("#3671C6", "black")).toBe("#3671C6");
  });
});
