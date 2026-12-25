import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clothAt, courseOf, edgeAt, linePlaces, SAMPLES, sizesOf, through } from "./cloth";
import { between, raceLaps, type Car } from "./laps";

describe("through", () => {
  const places = [19, 12, 12, 5, 6, 1];

  it("meets every value on its lap", () => {
    places.forEach((p, lap) => expect(through(places, lap)).toBeCloseTo(p, 9));
  });

  it("never leaves the two values it runs between", () => {
    for (let at = 0; at <= places.length - 1; at += 0.05) {
      const a = places[Math.floor(at)];
      const b = places[Math.min(places.length - 1, Math.floor(at) + 1)];
      expect(through(places, at)).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
      expect(through(places, at)).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
    }
  });

  it("holds the ends outside the laps, and takes a line of one value or none", () => {
    expect(through(places, -3)).toBe(19);
    expect(through(places, 99)).toBeCloseTo(1, 9);
    expect(through([7], 4)).toBe(7);
    expect(through([], 0)).toBe(0);
  });
});

describe("linePlaces", () => {
  const car = (more: Partial<Car>) => ({ out: false, finish: 5, places: [3, 2, 4], ...more }) as Car;

  it("ends on the official finish, without changing the car", () => {
    const c = car({});
    expect(linePlaces(c)).toEqual([3, 2, 5]);
    expect(c.places).toEqual([3, 2, 4]);
  });

  it("leaves a car that stopped at the last place it held, and one that never ran at its grid place", () => {
    expect(linePlaces(car({ out: true }))).toEqual([3, 2, 4]);
    expect(linePlaces(car({ disqualified: true }))).toEqual([3, 2, 4]);
    expect(linePlaces(car({ places: [3] }))).toEqual([3]);
  });
});

describe("courseOf", () => {
  const monza = raceLaps(JSON.parse(readFileSync("public/replays/2026/13.json", "utf8")));
  const H = 400;

  it("draws a place lower the further back it is, from the start to the finish", () => {
    const { offsets, climb } = courseOf(monza, { kind: "drive", driver: "ANT", from: 0, to: monza.laps }, H, false);
    expect(offsets).toHaveLength(monza.laps * SAMPLES + 1);
    const places = linePlaces(monza.by.ANT);
    places.forEach((p, lap) =>
      places.forEach((q, other) => {
        if (p > q) expect(offsets[lap * SAMPLES]).toBeGreaterThan(offsets[other * SAMPLES]);
      }),
    );
    // It climbs from the back to the front, so the cloth does too
    expect(climb).toEqual([1, 1]);
    expect(Math.max(...offsets)).toBeLessThan(H);
  });

  it("draws a gap by its seconds, on the side of whoever is behind", () => {
    const { offsets, climb } = courseOf(monza, { kind: "gap", drivers: ["ANT", "RUS"], from: 40, to: monza.laps }, H, false);
    expect(climb).toEqual([0, 0]);
    const seconds = Array.from({ length: monza.laps - 39 }, (_, i) => between(monza.by.ANT, monza.by.RUS, 40 + i) as number);
    const scale = Math.max(...offsets.map(Math.abs)) / Math.max(...seconds.map(Math.abs));
    seconds.forEach((s, i) => expect(offsets[i * SAMPLES]).toBeCloseTo(s * scale, 6));
  });
});

describe("the cloth", () => {
  const shape = { ...sizesOf(1200, 400, false), H: 400, mobile: false, split: false, climb: [1, 1] as [number, number] };

  it("runs from its left edge to its right, its top above its bottom all along", () => {
    for (let t = 0; t <= 1; t += 0.05) {
      expect(edgeAt(shape, "top", t)).toBeLessThan(edgeAt(shape, "bottom", t));
      expect(clothAt(shape, t, 0).y).toBeLessThan(clothAt(shape, t, 1).y);
      if (t > 0.05) expect(clothAt(shape, t, 0.5).x).toBeGreaterThan(clothAt(shape, t - 0.05, 0.5).x);
    }
  });
});
