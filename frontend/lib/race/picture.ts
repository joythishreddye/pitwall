import { z } from "zod/v4";
import { between, type RaceLaps } from "./laps";
import { pauseAt, type View } from "./story";

/** What the chat says to draw beside a race page's answer (the stream's `picture` event). */
const PictureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("drive"), drivers: z.tuple([z.string()]), from: z.int().min(0), to: z.int() }),
  z.object({ kind: z.literal("gap"), drivers: z.tuple([z.string(), z.string()]), from: z.int().min(1), to: z.int() }),
  z.object({ kind: z.literal("moment"), drivers: z.array(z.string()).max(3), at: z.int().min(1) }),
]);

/** The picture as the flag draws it, or null when it doesn't fit this race: then the answer is words only. */
export function viewOf(data: unknown, race: RaceLaps): View | null {
  const parsed = PictureSchema.safeParse(data);
  if (!parsed.success || race.ends) return null;
  const picture = parsed.data;
  const cars = picture.drivers.map((code) => (Object.hasOwn(race.by, code) ? race.by[code] : null));
  if (cars.includes(null) || new Set(picture.drivers).size < picture.drivers.length) return null;
  const last = Math.min(race.laps, ...cars.map((c) => c?.laps ?? 0));
  if (picture.kind === "moment") {
    // A moment is one car's race up to that lap: the first driver named, or the winner
    const car = cars[0] ?? race.cars[0];
    if (picture.at > last || picture.at > car.laps) return null;
    return { kind: "drive", driver: car.code, from: 0, to: car.laps, stop: picture.at };
  }
  if (picture.to > last || picture.from >= picture.to) return null;
  const [a, b] = cars;
  if (picture.kind === "gap" && a && b) {
    // Between two cars on a lap whose gap nobody knows, a line would be made up; a stoppage's laps are drawn across
    const unknown = (lap: number) => between(a, b, lap) === null && pauseAt(race, lap, a, b)?.kind !== "red";
    if (Array.from({ length: picture.to - picture.from + 1 }, (_, i) => picture.from + i).some(unknown)) return null;
  }
  return picture.kind === "gap"
    ? { kind: "gap", drivers: picture.drivers, from: picture.from, to: picture.to }
    : { kind: "drive", driver: picture.drivers[0], from: picture.from, to: picture.to };
}
