import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { BriefingSchema, type Briefing } from "@/lib/schemas/briefing";

// However soon the page changes, it asks again at most once a minute
const MIN_DELAY_MS = 60_000;
// The data changes without the clock too (a refresh, a new calendar), so an open tab asks at least hourly
const DATA_DELAY_MS = 60 * 60_000;
// While a race's result isn't in, every 5 minutes: the result arriving is a data change, not a clock one
const RESULTS_SOON_DELAY_MS = 5 * 60_000;

/** The reader's IANA zone, so the briefing's times come back in it. */
function readerZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/**
 * How long until the briefing should be asked for again: its `validUntil` (the next instant the clock
 * alone changes the page: a session starting, the race ending), but at least once a minute apart and at
 * most an hour, or 5 minutes while the result is due.
 */
export function refetchDelay(
  validUntil: string | null,
  phase: Briefing["phase"] | undefined,
  now: number = Date.now(),
): number {
  const cap = phase === "results_soon" ? RESULTS_SOON_DELAY_MS : DATA_DELAY_MS;
  const at = validUntil ? Date.parse(validUntil) : Number.NaN;
  if (Number.isNaN(at)) return cap;
  return Math.min(cap, Math.max(MIN_DELAY_MS, at - now));
}

/** Whether the briefing went stale while the tab was hidden (a hidden tab skips its timed asks). */
function staleOnReturn(briefing: Briefing | undefined, fetchedAt: number, now: number = Date.now()): boolean {
  if (!briefing) return false;
  const at = briefing.validUntil ? Date.parse(briefing.validUntil) : Number.NaN;
  return now >= fetchedAt + refetchDelay(briefing.validUntil, briefing.phase, fetchedAt) || at <= now;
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
    refetchInterval: (query) => refetchDelay(query.state.data?.validUntil ?? null, query.state.data?.phase),
    refetchOnWindowFocus: (query) => staleOnReturn(query.state.data, query.state.dataUpdatedAt),
  });
}
