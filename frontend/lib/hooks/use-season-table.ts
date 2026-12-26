import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { SeasonTableSchema, type SeasonTable } from "@/lib/schemas/season-table";

/** A season's championship after every round. The server reads a season it hasn't been asked for lately in a second or two. */
const TIMEOUT_MS = 10_000;

export function useSeasonTable(year: number) {
  return useQuery<SeasonTable>({
    queryKey: ["season-table", year],
    queryFn: async () => {
      const data = await api.get(`/api/v1/standings/${year}/table`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      return SeasonTableSchema.parse(data);
    },
  });
}
