import { describe, expect, it } from "vitest";
import { GEARED, lean, marksUp, NARROW, numbersOf, PHONE, roomOf, SECTOR, TIP_MOST, type Room } from "./room";

/** The windows the scales are drawn in, with the room each leaves them */
const SIZES: [width: number, height: number, window?: number][] = [
  ...[320, 340, 360, 390, 412, 430, 540, 600, 700, 760].map((width): [number, number] => [width, 452]),
  ...[761, 768, 820, 900, 1000, 1001, 1024, 1100, 1180].map((width): [number, number] => [width, 560]),
  ...[1181, 1280, 1300, 1366, 1440, 1500, 1501, 1680, 1910, 2560].flatMap((width) => [470, 512, 600, 700, 900, 1200].map((height): [number, number] => [width, height])),
  // Beside a scrollbar
  [746, 560, 761],
  [1166, 512, 1181],
  [1166, 900, 1181],
];
const SEASONS = [20, 21, 22, 23, 24, 25].flatMap((drivers) => [17, 21, 22, 23, 24].map((races) => ({ drivers, races, most: 33 })));

const each = (check: (room: Room, season: (typeof SEASONS)[number], at: string) => void) => {
  for (const [width, height, window] of SIZES) for (const season of SEASONS) check(roomOf(width, height, season, window), season, `${width}x${height}, ${season.drivers} drivers, ${season.races} races`);
};
/** How far an end of the beam goes up or down at rest, with one of them this many points ahead */
const rise = ({ arm }: Room, lead: number) => arm * Math.sin(Math.abs(lean(lead)) / GEARED);
/** More than anybody has ever won or lost by */
const MOST = 600;

describe("roomOf", () => {
  it("is laid out for the window, as the page's styles are, not for what a scrollbar leaves of it", () => {
    const season = { drivers: 22, races: 23, most: 33 };
    expect(roomOf(1166, 900, season, 1181).narrow).toBe(false);
    expect(roomOf(1165, 900, season, 1180).narrow).toBe(true);
    expect(roomOf(746, 560, season, 761).phone).toBe(false);
  });

  it("gives everything a size", () => {
    each((room, { races }, at) => {
      const { weight, dial, letters, pitch, rowHeight, arm, cord, fall, scale } = room;
      const sizes = [weight.width, weight.height, weight.disc, weight.point, weight.small, dial.first, dial.last, dial.step, letters.size, pitch, rowHeight, arm, cord, fall, scale];
      for (const n of sizes) expect(n, at).toBeGreaterThan(0);
      expect(weight.disc * races, at).toBeCloseTo(weight.height, 6);
      expect(dial.first + dial.step * races, at).toBeCloseTo(dial.last, 6);
      // On the rail a weight is a small one of the same
      expect(weight.small, at).toBeLessThan(1);
    });
  });

  it("hangs everybody on the page, a row under another where they'd stand too close", () => {
    each(({ hooks, pad, width, height, rail, rows, per, pitch, rowHeight, hang, phone }, { drivers }, at) => {
      expect(hooks, at).toHaveLength(drivers);
      expect(rows * per, at).toBeGreaterThanOrEqual(drivers);
      const across = hooks.map(({ x }) => x);
      const down = hooks.map(({ y }) => y);
      expect(Math.min(...across) - pitch / 2, at).toBeGreaterThanOrEqual(pad - 0.01);
      expect(Math.max(...across) + pitch / 2, at).toBeLessThanOrEqual(width - pad + 0.01);
      expect(Math.min(...down), at).toBeGreaterThanOrEqual(rail);
      expect(Math.max(...down) + hang, at).toBeLessThanOrEqual(height);
      // Two rows take no more of the scales' room than they'd need with none between them
      if (rows === 2) expect(rail, at).toBeCloseTo(height - 2 * ((phone ? 42 : 58) + 34) - 2, 6);
      // The line under a name in the first row stays clear of the second row's rail, whose upper line is 4px over it
      if (rows === 2) expect(rowHeight - 4 - (hang + 2), at).toBeGreaterThanOrEqual(2);
      // Nobody hangs where somebody else does
      expect(new Set(hooks.map(({ x, y }) => `${x} ${y}`)).size, at).toBe(drivers);
    });
  });

  it("gives a finger room for every name, from the narrowest phone sold on", () => {
    each(({ width, pitch, hang }, _, at) => {
      if (width >= 360) expect(pitch, at).toBeGreaterThanOrEqual(24);
      expect(hang, at).toBeGreaterThanOrEqual(44);
    });
  });

  it("keeps the dial between the two weights and over the rail", () => {
    each(({ dial, pivot, rail, middle, arm, weight }, _, at) => {
      expect(dial.y, at).toBeGreaterThan(pivot);
      expect(dial.y + dial.last, at).toBeLessThan(rail);
      expect(middle - dial.last * Math.sin(SECTOR), at).toBeGreaterThan(middle - arm + weight.width / 2);
    });
  });

  it("names the leads round the dial's foot, none of them over another", () => {
    each(({ dial, phone }, _, at) => {
      const { out, size } = numbersOf(phone);
      const boxes = dial.leads.map((lead) => ({
        lead,
        x: (dial.last + out) * Math.sin(lean(lead)),
        y: (dial.last + out) * Math.cos(lean(lead)),
        // A digit is just over half as wide as the letters are big, and three quarters as tall
        half: (String(lead).length * size * 0.54) / 2,
      }));
      expect(dial.leads[0], at).toBe(0);
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          expect(Math.abs(a.x - b.x) > a.half + b.half || Math.abs(a.y - b.y) > size * 0.77, `${at}: ${a.lead} and ${b.lead}`).toBe(true);
        }
      }
    });
    const named = (width: number, height: number) => roomOf(width, height, { drivers: 25, races: 23, most: 33 }).dial.leads;
    // A laptop, a big window, and a low one
    expect(named(1430, 559)).toEqual([0, 10, 25, 50, 100, 200]);
    expect(named(1910, 696)).toEqual([0, 10, 25, 50, 100, 200]);
    expect(named(1280, 470)).toEqual([0, 10, 50, 200]);
  });

  it("keeps the weights inside the page and over the rail, however far one is ahead", () => {
    each((room, _, at) => {
      const { middle, arm, weight, width, pivot, cord, rail } = room;
      expect(middle - arm - weight.width / 2, at).toBeGreaterThanOrEqual(0);
      expect(middle + arm + weight.width / 2, at).toBeLessThanOrEqual(width);
      expect(pivot + rise(room, MOST) + cord + weight.height, at).toBeLessThanOrEqual(rail);
    });
  });

  it("keeps the beam's highest end inside the scales, and under the two names over it on a small screen", () => {
    each((room, _, at) => {
      expect(room.pivot - rise(room, MOST), at).toBeGreaterThanOrEqual(room.width <= NARROW ? 28 : 0);
    });
  });

  it("writes the names on the rail only where no two neighbours touch", () => {
    const at = (width: number, names: number) => roomOf(width, 900, { drivers: 25, races: 23, most: 33, names }).letters;
    expect(at(1440, 51)).toEqual({ size: 13, name: true });
    expect(at(1240, 51)).toEqual({ size: 14, name: false });
    expect(at(1240, 40)).toEqual({ size: 13, name: true });
    expect(at(1910, 51)).toEqual({ size: 15, name: true });
    expect(at(1910, 64)).toEqual({ size: 13, name: true });
  });

  it("has a layout for a phone, a tablet and a desk", () => {
    const at = (width: number) => {
      const { narrow, phone, letters } = roomOf(width, 560, { drivers: 25, races: 23, most: 33 });
      return [narrow, phone, letters.name];
    };
    expect(at(390)).toEqual([true, true, false]);
    expect(at(PHONE)).toEqual([true, true, true]);
    expect(at(PHONE + 1)).toEqual([true, false, true]);
    expect(at(NARROW)).toEqual([true, false, false]);
    expect(at(1440)).toEqual([false, false, true]);
  });
});

describe("lean", () => {
  it("is level at nothing, the same either way, and always more for more", () => {
    expect(Math.abs(lean(0))).toBe(0);
    for (const lead of [1, 8, 98, 350]) expect(lean(-lead)).toBe(-lean(lead));
    for (let lead = 0; lead < MOST; lead++) expect(lean(lead + 1)).toBeGreaterThan(lean(lead));
  });

  it("never takes the needle off the dial, nor the beam past its stop", () => {
    expect(lean(MOST)).toBeLessThan(SECTOR);
    expect(lean(MOST) / GEARED).toBeLessThan(TIP_MOST);
  });
});

describe("marksUp", () => {
  it("has no mark for the beam's ends among the years over them, however wide the window", () => {
    each((room, _, at) => {
      const up = marksUp(room);
      if (room.narrow) return expect(up, at).toBe(12);
      expect(room.pivot - (room.arm + 24) * Math.sin((up * Math.PI) / 180), at).toBeGreaterThanOrEqual(48);
      expect(up, at).toBeGreaterThanOrEqual(6);
    });
  });

  it("keeps them all on a laptop, where the highest stands clear", () => {
    expect(marksUp(roomOf(1440, 560, { drivers: 25, races: 23, most: 33 }))).toBe(12);
  });
});
