import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { replayPath, roundsOf, SEASONS_WITH_LAPS } from "@/lib/race/files";
import { raceLine } from "@/lib/races/lines";
import { ReplaySchema } from "@/lib/schemas/replay";

// Written once, when the site is built: a season's lap files only change with a deploy
export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => SEASONS_WITH_LAPS.map((season) => ({ season: String(season) }));

// The folder is written out in its own path, so the build sends these files with the route and not the whole project
const laps = (file: string) => readFile(join(process.cwd(), "public", "replays", file), "utf8");

/** Who led each race of a season, lap by lap: what the Races page draws its line from. */
export async function GET(_request: Request, { params }: { params: Promise<{ season: string }> }) {
  const season = Number((await params).season);
  const races = await Promise.all(
    roundsOf(season).map(async (round) => {
      const path = replayPath(season, round) as string;
      return raceLine(ReplaySchema.parse(JSON.parse(await laps(path.replace("/replays/", "")))));
    }),
  );
  return Response.json(races);
}
