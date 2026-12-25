import { describe, expect, it } from "vitest";
import { linePlaces, through } from "./flag";
import type { Car } from "./laps";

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
