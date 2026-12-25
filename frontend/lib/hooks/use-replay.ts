import { useQuery } from "@tanstack/react-query";
import { replayPath } from "@/lib/race/files";
import type { Replay } from "@/lib/race/laps";
import { ReplaySchema } from "@/lib/schemas/replay";

/** A static file, but a phone can still lose the connection part-way */
const TIMEOUT_MS = 10_000;

/**
 * A race's laps, from its file on the site itself (never the API). `path` is null for a race without one, and nothing is
 * asked for. Finished races don't change under an open page, so it's read once.
 */
export function useReplay(race: { season: number; round: number } | undefined) {
  const path = race ? replayPath(race.season, race.round) : null;
  const query = useQuery<Replay>({
    queryKey: ["replay", path],
    queryFn: async ({ signal }) => {
      const late = AbortSignal.timeout(TIMEOUT_MS);
      // Safari before 17.4 can't join two signals: there a file still arriving when the page is left runs on
      const response = await fetch(path as string, { signal: "any" in AbortSignal ? AbortSignal.any([signal, late]) : late });
      if (!response.ok) throw new Error(`${path} answered ${response.status}`);
      return ReplaySchema.parse(await response.json());
    },
    enabled: path !== null,
    staleTime: Infinity,
  });
  return { ...query, path };
}
