"use client";

import { useBriefing } from "@/lib/hooks/use-briefing";
import { usePassed } from "@/lib/hooks/use-passed";
import { DataLinkDown } from "@/components/data-link-down";
import { ScannerLine } from "@/components/ui/scanner-line";
import { AfterRaceView, OffSeasonView, RaceWeekView } from "@/components/home";

/**
 * The homepage in the new look (DESIGN.md, option A, the race broadcast): one briefing request picks the view (race
 * week, after a race or the off-season) and brings its hero's story, the engineer's lines, the chips and the
 * picture; each view asks for its tables and the next race. The page calls the chat only when someone asks.
 */
export default function HomePage() {
  const briefing = useBriefing();
  const { data, isFetching, refetch } = briefing;
  // Race week's session tags and race state hold until the briefing's validUntil. The page asks again at most once a
  // minute and keeps its briefing through a failed ask, so from that moment the page stops showing them itself
  const stale = usePassed(data?.validUntil ?? null);

  // A load failed and nothing has arrived. Unlike the error and loading flags, this holds through a retry: a
  // refetch with no data clears the error and goes back to pending, which would unmount the notice, flash the
  // loader and restart the notice's limited auto-retries from zero on every failure
  if (!data && briefing.errorUpdateCount > 0) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-8 md:px-10">
        <DataLinkDown onRetry={() => void refetch()} isRetrying={isFetching} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4 py-32">
        <ScannerLine className="w-full max-w-md" via="via-pw-red" />
        <p className="font-display text-[14px] font-semibold tracking-[0.12em] text-pw-muted">LOADING THE BRIEFING</p>
      </div>
    );
  }

  const picture = data.picture;
  return (
    <div className="font-body">
      {picture.kind === "podium" && <AfterRaceView briefing={data} picture={picture} />}
      {picture.kind === "sessions" && <RaceWeekView briefing={data} picture={picture} stale={stale} />}
      {picture.kind === "title_fight" && <OffSeasonView briefing={data} picture={picture} />}
    </div>
  );
}
