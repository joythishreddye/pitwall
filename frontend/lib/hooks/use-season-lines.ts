import { useQuery } from "@tanstack/react-query";
import type { RaceLine } from "@/lib/races/lines";
import { RaceLinesSchema } from "@/lib/schemas/lines";
import { SEASONS_WITH_LAPS } from "@/lib/race/files";

/** A small static file, but a phone can still lose the connection part-way */
const TIMEOUT_MS = 10_000;

/**
 * Who led each race of a season, from its file on the site itself (never the API). A season without one has none, and
 * nothing is asked for. Finished races don't change under an open page, so it's read once.
 */
export function useSeasonLines(season: number) {
  const has = SEASONS_WITH_LAPS.includes(season);
  const query = useQuery<RaceLine[]>({
    queryKey: ["season-lines", season],
    queryFn: async () => {
      const response = await fetch(`/races/lines/${season}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`/races/lines/${season} answered ${response.status}`);
      return RaceLinesSchema.parse(await response.json());
    },
    enabled: has,
    staleTime: Infinity,
  });
  return { ...query, lines: has ? (query.data ?? (query.isError ? ("failed" as const) : ("loading" as const))) : NONE };
}

const NONE: RaceLine[] = [];
