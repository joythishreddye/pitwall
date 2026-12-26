import { describe, expect, it } from "vitest";
import { airOf, layoutOf, leftOf } from "./air";

const ROOMS = [
  { width: 1391, height: 572, window: 1910 },
  { width: 1003, height: 511, window: 1430 },
  { width: 720, height: 420, window: 768 },
  { width: 358, height: 196, window: 390 },
];
const numbers = (d: string) => (d.match(/-?\d+\.\d+/g) ?? []).map(Number);

describe("airOf", () => {
  it.each(ROOMS)("gives every driver a line from his name to the far side, inside the picture ($window px)", (room) => {
    for (const drivers of [20, 21, 25]) {
      const { lines } = airOf(drivers, room);
      expect(lines).toHaveLength(drivers);
      expect(lines.filter((l) => l.left)).toHaveLength(leftOf(drivers));
      for (const { d, left, x, y } of lines) {
        const v = numbers(d);
        const [start, end] = [v.slice(0, 2), v.slice(-2)];
        // The dot by his name is where his line begins, or ends at the right
        const near = left ? start : end;
        expect(near[0]).toBeCloseTo(x, 1);
        expect(near[1]).toBeCloseTo(y, 1);
        const far = left ? end : start;
        expect(Math.abs(far[0] - (left ? room.width : 0))).toBeLessThanOrEqual(10);
        for (let i = 1; i < v.length; i += 2) {
          expect(v[i]).toBeGreaterThanOrEqual(0);
          expect(v[i]).toBeLessThanOrEqual(room.height);
        }
      }
    }
  });

  it("keeps the names' order down each side", () => {
    const { lines } = airOf(25, ROOMS[0]);
    for (const side of [lines.filter((l) => l.left), lines.filter((l) => !l.left)]) {
      for (let i = 1; i < side.length; i++) expect(side[i].y).toBeGreaterThan(side[i - 1].y);
    }
  });

  it("draws a car, and no lines, before there's anybody", () => {
    const air = airOf(0, ROOMS[0]);
    expect(air.lines).toEqual([]);
    // Turned round: its nose is to the right
    expect(air.car).toMatch(/^translate\(\d+\.\d+ \d+\.\d+\) scale\(-0\.\d+ 0\.\d+\)$/);
    expect(air.around).toBeGreaterThan(300);
  });
});

it("layoutOf goes by the window", () => {
  expect([390, 759, 760, 1000, 1001].map(layoutOf)).toEqual(["phone", "phone", "tablet", "tablet", "wide"]);
});
