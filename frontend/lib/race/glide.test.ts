import { describe, expect, it } from "vitest";
import { lookingAs, spotOf } from "./glide";

describe("a race's track on its way to its page", () => {
  it("stands in the middle of its box, as big as the box's tighter side lets it be", () => {
    // 77 by 48 px for an outline 500 units wide and 200 high: the width decides
    expect(spotOf({ left: 40, top: 70, width: 77, height: 48 }, { width: 500, height: 200 })).toEqual({ x: 78.5, y: 94, unit: 77 / 500 });
    // As high as it's wide: the height does
    expect(spotOf({ left: 0, top: 0, width: 77, height: 48 }, { width: 500, height: 500 }).unit).toBe(48 / 500);
  });

  it("starts looking as it did on the Races page", () => {
    const from = { x: 1300, y: 830, unit: 0.25 };
    expect(lookingAs(from, { x: 80, y: 94, unit: 0.125 })).toBe("translate(1220px, 736px) scale(2)");
    expect(lookingAs(from, from)).toBe("translate(0px, 0px) scale(1)");
  });
});
