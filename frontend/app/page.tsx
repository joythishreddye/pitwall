"use client";

import { useBriefing } from "@/lib/hooks/use-briefing";
import { usePassed } from "@/lib/hooks/use-passed";
import { DataLinkDown } from "@/components/data-link-down";
import { HomeMap } from "@/components/home-map";
import { MapLoading } from "@/components/home-map/home-map";

/**
 * The homepage (DESIGN.md, The homepage): the season, mapped. One briefing request says the point of the year (the
 * off-season, race week or after a race); the map brings the season's tracks. The page is light top to bottom, the
 * top bar and footer included (data-home-map, globals.css). It calls the chat only when someone asks.
 */
export default function HomePage() {
  const briefing = useBriefing();
  const { data, isFetching, refetch } = briefing;
  // Race week's "the race is on" holds until the briefing's validUntil; the page asks again at most once a minute and
  // keeps its briefing through a failed ask, so from that moment the map stops saying it
  const stale = usePassed(data?.validUntil ?? null);

  // A load failed and nothing has arrived. Unlike the error and loading flags, this holds through a retry: a
  // refetch with no data clears the error and goes back to pending, which would unmount the notice, flash the
  // loader and restart the notice's limited auto-retries from zero on every failure
  return (
    <div data-home-map="" className="bg-map-chalk font-body text-map-ink">
      {!data && briefing.errorUpdateCount > 0 ? (
        <div className="mx-auto w-full max-w-[1440px] px-4 py-8 md:px-10">
          <DataLinkDown onRetry={() => void refetch()} isRetrying={isFetching} />
        </div>
      ) : !data ? (
        <MapLoading label="LOADING THE SEASON" />
      ) : (
        <HomeMap briefing={data} stale={stale} />
      )}
    </div>
  );
}
