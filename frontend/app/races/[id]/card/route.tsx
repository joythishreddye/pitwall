import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { CARD, RaceCard } from "@/components/race/race-card";
import { endsStory } from "@/lib/race/ends";
import { replayPath } from "@/lib/race/files";
import { loadRace } from "@/lib/race/load";
import { resultOf } from "@/lib/race/result";
import { storyOf } from "@/lib/race/story";
import { ReplaySchema } from "@/lib/schemas/replay";
import type { RaceDetail } from "@/lib/schemas/races";

const FONTS = [
  { name: "Barlow", weight: 500, file: "barlow-500-latin.ttf" },
  { name: "Barlow", weight: 600, file: "barlow-600-latin.ttf" },
  { name: "Barlow Condensed", weight: 800, file: "barlow-condensed-800-latin.ttf" },
] as const;
// Each folder is written out in its own path, so the build sends these files with the route and not the whole project
const font = (file: string) => readFile(join(process.cwd(), "app", "fonts", file));
const laps = (file: string) => readFile(join(process.cwd(), "public", "replays", file), "utf8");

/**
 * A shared race link's picture. The site keeps one for a day, then shows it while it draws the next, so a result the
 * stewards change reaches it. A race with no result, or one that can't be drawn, gets the site's own picture.
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const race = await loadRace((await params).id);
    const picture = race && (await draw(race));
    if (picture) {
      const kept = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";
      return new Response(picture, { headers: { "Content-Type": "image/png", "Cache-Control": kept } });
    }
  } catch {
    // The API or a file didn't answer
  }
  return new Response(null, { status: 307, headers: { Location: "/opengraph-image.png", "Cache-Control": "no-store" } });
}

async function draw(race: RaceDetail): Promise<ArrayBuffer | null> {
  const path = replayPath(race.season, race.round);
  const replay = path ? ReplaySchema.parse(JSON.parse(await laps(path.replace("/replays/", "")))) : null;
  const result = resultOf(race.results, replay);
  if (!result) return null;
  const fonts = await Promise.all(FONTS.map(async ({ file, ...f }) => ({ ...f, style: "normal" as const, data: await font(file) })));
  const story = result.race.ends ? endsStory(result.race, "none") : storyOf(result.race);
  // Drawn whole before it's sent, so a failure can still fall back
  return new ImageResponse(
    <RaceCard name={`${race.season} ${race.name}`} story={story} race={result.race} colour={(car) => result.colours[car.code]} />,
    { ...CARD, fonts },
  ).arrayBuffer();
}
