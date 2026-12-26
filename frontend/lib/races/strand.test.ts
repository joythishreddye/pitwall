import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { roundsOf, SEASONS_WITH_LAPS } from "@/lib/race/files";
import type { Replay } from "@/lib/race/laps";
import { raceLine, type RaceLine } from "./lines";
import { along, boxOf, firstPart, handAt, lapAt, lapPlace, raceBeside, strandOf, type Piece, type Strand } from "./strand";

const file = (season: number, round: number) =>
  JSON.parse(readFileSync(new URL(`../../public/replays/${season}/${String(round).padStart(2, "0")}.json`, import.meta.url), "utf8")) as Replay;
const SEASONS = new Map<number, RaceLine[]>(SEASONS_WITH_LAPS.map((season) => [season, roundsOf(season).map((round) => raceLine(file(season, round)))]));
/** The line's box at the windows the page is judged at: a wide laptop, a laptop, a tablet and two phones */
const SIZES = [[1910, 588, false], [1440, 556, false], [768, 560, false], [390, 470, true], [360, 450, true]] as const;
const CASES = SEASONS_WITH_LAPS.flatMap((season) => SIZES.map(([W, H, phone]) => ({ season, W, H, phone })));

const first = (piece: Piece) => piece.curves[0][0];
const last = (piece: Piece) => piece.curves[piece.curves.length - 1][3];
/** How far the line turns over these pieces, in whole turns: one for each loop */
function loops(pieces: Piece[]): number {
  const angles = pieces.flatMap((p) => Array.from({ length: 121 }, (_, i) => along(p, i / 120).angle));
  let turned = 0;
  let most = 0;
  let from = 0;
  let count = 0;
  angles.slice(1).forEach((a, i) => {
    const step = Math.atan2(Math.sin(a - angles[i]), Math.cos(a - angles[i]));
    turned += step;
    most = turned - from;
    if (Math.abs(most) > 1.6 * Math.PI) {
      count++;
      from = turned + Math.sign(most) * (2 * Math.PI - Math.abs(most));
    }
  });
  return count;
}

describe.each(CASES)("the line of $season in $W by $H", ({ season, W, H, phone }) => {
  const races = SEASONS.get(season) as RaceLine[];
  const strand: Strand = strandOf(races, W, H, phone);

  it("has every race once, in order, and never breaks", () => {
    expect(strand.races.map((r) => r.index)).toEqual(races.map((_, i) => i));
    expect(strand.rows.reduce((n, r) => n + r.count, 0)).toBe(races.length);
    strand.order.slice(1).forEach(({ piece }, i) => {
      const before = last(strand.order[i].piece);
      expect(Math.hypot(first(piece)[0] - before[0], first(piece)[1] - before[1])).toBeLessThan(0.01);
    });
  });

  it("loops once for each change of leader", () => {
    strand.races.forEach(({ pieces }, i) => {
      expect(pieces.length).toBe(races[i].led.length);
      expect(loops(pieces), `round ${races[i].round}`).toBe(races[i].led.length - 1);
    });
  });

  it("stays in its box, over the names of its row", () => {
    for (const { piece, row, race } of strand.order) {
      for (const { x, y } of piece.samples) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(W);
        if (race === null) continue;
        expect(y).toBeGreaterThan(strand.rows[row].top);
        expect(y).toBeLessThan(strand.rows[row].top + strand.rowHeight * 0.86);
      }
    }
  });

  it("has a place for every lap, with the driver who led it", () => {
    strand.races.forEach((stretch, i) => {
      for (const spell of races[i].led) {
        for (let lap = spell.from; lap <= spell.to; lap++) {
          const there = lapAt(stretch, lapPlace(stretch, lap));
          expect(there.lap).toBe(lap);
          expect(there.spell).toBe(spell);
        }
      }
    });
  });

  it("follows a hand to every race, and round every turn", () => {
    const seen = new Set<number>();
    for (const { index, x0, row } of strand.races) {
      const hand = handAt(strand, x0 + (row.dir * row.cell) / 2, row.top + strand.rowHeight / 2);
      expect(hand.race).toBe(index);
      expect(hand.t).toBeCloseTo(0.5, 5);
      seen.add(hand.race);
    }
    expect(seen.size).toBe(races.length);
    for (const { row, next, x, middle, piece } of strand.turns) {
      const outside = x + row.dir * strand.bulge;
      const { place } = handAt(strand, outside, middle);
      expect(place?.x).toBeCloseTo(outside, 0);
      expect(place?.y).toBeCloseTo(middle, 0);
      expect(handAt(strand, outside, row.middle + 1).race).toBe(row.first + row.count - 1);
      expect(handAt(strand, outside, next.middle - 1).race).toBe(next.first);
      expect(piece.length).toBeGreaterThan(0);
    }
  });

  it("has the race under the hand under its link too, so a click opens the race that's shown", () => {
    const boxes = strand.races.map((stretch) => boxOf(strand, stretch));
    const wrong: string[] = [];
    for (let y = 1; y < H; y += 7) {
      for (let x = 1; x < W; x += 7) {
        const link = boxes.findIndex((b) => x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height);
        const { race } = handAt(strand, x, y);
        if (link !== race) wrong.push(`${x},${y}: ${link} for ${race}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("the line's other shapes", () => {
  const race = (round: number, led: RaceLine["led"] | null, laps = 50) => ({ round, laps, led });

  it("runs straight through a race whose laps aren't known, and names nobody", () => {
    const strand = strandOf([race(1, null), race(2, null)], 1440, 556, false);
    expect(strand.races.map((r) => r.pieces.length)).toEqual([1, 1]);
    expect(lapAt(strand.races[0], 0.5).spell.last).toBe("");
  });

  it("holds a season of one race", () => {
    const strand = strandOf([race(1, null)], 390, 470, true);
    expect(strand.rows).toHaveLength(1);
    expect(strand.turns).toEqual([]);
    expect(handAt(strand, 380, 469)).toMatchObject({ race: 0, t: 1 });
  });

  it("goes up and down between rows, to the race nearest across", () => {
    const strand = strandOf(SEASONS.get(2026) as RaceLine[], 1440, 556, false);
    // Eight, eight and seven: the second row runs right to left, so the race under the first is the sixteenth
    expect(strand.rows.map((r) => r.count)).toEqual([8, 8, 7]);
    expect(raceBeside(strand, 0, true)).toBe(15);
    expect(raceBeside(strand, 15, false)).toBe(0);
    expect(raceBeside(strand, 0, false)).toBe(0);
    expect(raceBeside(strand, 22, true)).toBe(22);
  });

  it("draws the first part of a piece up to where the pen is", () => {
    const { pieces } = strandOf(SEASONS.get(2026) as RaceLine[], 1440, 556, false).races[12];
    const part = firstPart(pieces[1], 0.4);
    const pen = along(pieces[1], 0.4);
    const tip = part[part.length - 1][3];
    expect(tip[0]).toBeCloseTo(pen.x, 3);
    expect(tip[1]).toBeCloseTo(pen.y, 3);
    expect(firstPart(pieces[1], 0)).toEqual([]);
  });
});
