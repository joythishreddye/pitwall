import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { BriefingSchema, type Briefing } from "@/lib/schemas/briefing";

// setTimeout's longest delay; a longer refetch interval would fire at once
const MAX_DELAY_MS = 2 ** 31 - 1;
// However soon the page changes, it asks again at most once a minute
const MIN_DELAY_MS = 60_000;

/** The reader's IANA zone, so the briefing's times come back in it. */
function readerZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * How long until the briefing should be asked for again: its `validUntil`, the next instant the
 * clock alone changes the page (a session starting, the race ending), clamped to [1 min, ~24.8 days].
 * False when nothing changes on its own (the off-season with no dates).
 */
export function refetchDelay(validUntil: string | null, now: number = Date.now()): number | false {
  if (!validUntil) return false;
  const at = Date.parse(validUntil);
  if (Number.isNaN(at)) return false;
  return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, at - now));
}

/** The homepage's briefing: one request, in the reader's zone, asked again when it goes stale. */
export function useBriefing() {
  const tz = readerZone();
  return useQuery<Briefing>({
    queryKey: ["briefing", tz],
    queryFn: async () => {
      const data = await api.get("/api/v1/briefing", { params: { tz } });
      return BriefingSchema.parse(data);
    },
    refetchInterval: (query) => refetchDelay(query.state.data?.validUntil ?? null),
  });
}
