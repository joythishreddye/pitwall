import { describe, expect, it } from "vitest";
import { CIRCUIT_META, circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";

describe("getCircuitMeta", () => {
  it("finds Sepang, round 16's circuit in 2026, by the API's name", () => {
    const meta = getCircuitMeta("Sepang International Circuit");
    expect(meta?.key).toBe("sepang");
    expect(meta?.lengthKm).toBe(5.543);
    expect(meta?.turns).toBe(15);
  });

  it("finds Qatar's circuit, which the API calls Lusail, under Jolpica's id", () => {
    expect(getCircuitMeta("Lusail International Circuit")?.key).toBe("losail");
  });

  it("finds nothing for a circuit it doesn't know", () => {
    expect(getCircuitMeta("Kyalami Grand Prix Circuit")).toBeUndefined();
  });
});

describe("circuitPaths", () => {
  it("draws every circuit that has facts, so no race card is left without its outline", () => {
    const missing = Object.keys(CIRCUIT_META).filter((key) => !circuitPaths[key]);
    expect(missing).toEqual([]);
  });

  it("starts each outline with a move and gives it the shared 500 by 500 viewBox", () => {
    for (const [key, { d, viewBox }] of Object.entries(circuitPaths)) {
      // A first move is absolute in either case (Red Bull Ring's starts with "m")
      expect(d, key).toMatch(/^[Mm]/);
      expect(viewBox, key).toBe("0 0 500 500");
    }
  });

  it.each(["sepang", "madring"])("keeps %s's outline inside the 500 by 500 box and closes it", (key) => {
    // Both are one absolute move and then relative curves, so each curve's last pair is a step to its end
    const [first, ...curves] = circuitPaths[key].d.split("c");
    const numbers = (part: string) => part.match(/-?(\d+\.?\d*|\.\d+)/g)?.map(Number) ?? [];
    const start = numbers(first);
    let [x, y] = start;
    expect(curves.length).toBeGreaterThan(100);
    for (const curve of curves) {
      const step = numbers(curve);
      expect(step).toHaveLength(6);
      x += step[4];
      y += step[5];
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(Math.max(x, y)).toBeLessThanOrEqual(500);
    }
    expect(Math.hypot(x - start[0], y - start[1])).toBeLessThan(1);
  });
});
