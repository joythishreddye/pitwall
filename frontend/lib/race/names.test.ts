import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { courseOf, sizesOf } from "./cloth";
import { raceLaps, type RaceLaps } from "./laps";
import { nameHeights, nameSpot, namesCovered, type NameSpot, type SplitFlag } from "./names";
import { storyOf, type View } from "./story";

type Gap = Extract<View, { kind: "gap" }>;
const read = (name: string) => raceLaps(JSON.parse(readFileSync(`public/replays/${name}`, "utf8")));
/** Every race whose page opens on the gap between two cars */
const splits = readdirSync("public/replays")
  .filter((season) => /^\d{4}$/.test(season))
  .flatMap((season) => readdirSync(`public/replays/${season}`).filter((name) => /^\d\d\.json$/.test(name)).map((name) => `${season}/${name}`))
  .map((name) => ({ name, race: read(name) }))
  .map(({ name, race }) => ({ name, race, view: storyOf(race).view }))
  .filter((r): r is { name: string; race: RaceLaps; view: Gap } => r.view.kind === "gap");

/** The flag's own size in a window: a large desktop, a laptop, a tablet and phones */
const FLAGS = {
  desktop: [1822, 595],
  laptop: [1353.6, 556],
  tablet: [721.92, 556],
  "tall tablet": [721.92, 652.72],
  "tall phone": [358, 502],
  phone: [358, 446],
  "short phone": [358, 396],
  "small phone": [328, 396],
};

function placed(race: RaceLaps, view: Gap, [W, H]: number[]) {
  const mobile = W < 700;
  const flag: SplitFlag = { W, H, mobile, ...sizesOf(W, H, mobile) };
  const { offsets } = courseOf(race, view, H, mobile);
  const offsetAt = (x: number) => {
    const t = Math.min(Math.max((x - flag.x0) / flag.span, 0), 1) * (offsets.length - 1);
    const i = Math.min(offsets.length - 2, Math.floor(t));
    return offsets[i] + (offsets[i + 1] - offsets[i]) * (t - i);
  };
  const spot = nameSpot(flag, Math.max(...view.drivers.map((code) => race.by[code].last.length)), offsetAt);
  return { flag, spot, offsetAt };
}

describe("nameSpot", () => {
  const singapore = { race: read("2026/17.json"), view: storyOf(read("2026/17.json")).view as Gap };

  it("puts both names in the split where it's wide and deep, each on its own car's side", () => {
    const { flag, spot, offsetAt } = placed(singapore.race, singapore.view, FLAGS.laptop);
    const { x, sign } = spot as NameSpot;
    const [a, b] = nameHeights(spot as NameSpot, flag, 1);
    expect(Math.sign(a - flag.H / 2)).toBe(sign);
    expect(Math.sign(b - flag.H / 2)).toBe(-sign);
    // Both stand between the two lines
    expect(Math.abs(a - flag.H / 2)).toBeLessThan(Math.abs(offsetAt(x)));
  });

  it("finds no place in a split too thin for them", () => {
    expect(placed(singapore.race, singapore.view, FLAGS.phone).spot).toBeNull();
  });

  it("never gives a place where the parked car hides one of them", () => {
    expect(splits.length).toBeGreaterThan(100);
    const hidden = Object.entries(FLAGS).flatMap(([size, box]) =>
      splits.flatMap(({ name, race, view }) => {
        const { flag, spot, offsetAt } = placed(race, view, box);
        const x = flag.x0 + flag.span;
        const d = offsetAt(x);
        const covered = spot && namesCovered(spot, flag, 1, { x, y: flag.H / 2 + d }, { x, y: flag.H / 2 - d });
        return covered?.some(Boolean) ? [`${name} on a ${size}`] : [];
      }),
    );
    expect(hidden).toEqual([]);
  });
});
