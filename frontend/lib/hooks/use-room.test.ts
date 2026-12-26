import { describe, expect, it } from "vitest";
import { stylesWidth } from "./use-room";

/** A browser whose styles count the window as this wide */
const counts = (wide: number) => (query: string) => wide >= Number(/min-width: (\d+)px/.exec(query)?.[1]);

describe("the window's width as the styles count it", () => {
  it("is the window's own where the scrollbar counts too", () => {
    expect(stylesWidth(1181, counts(1181))).toBe(1181);
  });

  it("is less a scrollbar in Safari, so the page and its styles are on the same side of a breakpoint", () => {
    expect(stylesWidth(1181, counts(1166))).toBe(1166);
    expect(stylesWidth(1196, counts(1181))).toBe(1181);
  });

  it("is under the window's where a zoomed one was rounded up", () => {
    expect(stylesWidth(1181, counts(1180.5))).toBe(1180);
  });

  it("is the window's own when no width near it matches", () => {
    expect(stylesWidth(1181, () => false)).toBe(1181);
  });
});
