"use client";

import { useBriefing } from "@/lib/hooks/use-briefing";
import { usePassed } from "@/lib/hooks/use-passed";
import { DataLinkDown } from "@/components/data-link-down";
import { ScannerLine } from "@/components/ui/scanner-line";
import { BriefingPanel } from "@/components/briefing/briefing-panel";
import { PicturePanel } from "@/components/briefing/picture-panel";
import { AskPanel } from "@/components/briefing/ask-panel";

/**
 * The briefing homepage (docs/briefs/001-briefing-homepage.md): one request picks the view (race week,
 * after a race or the off-season) and brings its lines, chips and picture. The page calls the chat only
 * when someone asks.
 */
export default function HomePage() {
  const briefing = useBriefing();
  const { data, isFetching, refetch } = briefing;
  // Race week's session tags and race state hold until the briefing's validUntil. The page asks again at most once a
  // minute and keeps its briefing through a failed ask, so from that moment the picture stops showing them itself
  const stale = usePassed(data?.validUntil ?? null);

  // A load failed and nothing has arrived. Unlike the error and loading flags, this holds through a retry: a
  // refetch with no data clears the error and goes back to pending, which would unmount the notice, flash the
  // loader and restart the notice's limited auto-retries from zero on every failure
  if (!data && briefing.errorUpdateCount > 0) {
    return (
      <div className="px-4 py-6 md:p-8">
        <DataLinkDown onRetry={() => void refetch()} isRetrying={isFetching} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4 py-32">
        <ScannerLine className="w-full max-w-md" />
        <p className="font-data text-xs uppercase tracking-widest text-f1-muted">Loading the briefing</p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1400px] px-4 py-6 md:p-8">
      <div className="mb-5 flex flex-col gap-1">
        <p className="font-data text-[11px] uppercase tracking-widest text-f1-muted">{data.eyebrow}</p>
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-f1-text">{data.title}</h1>
        <p className="text-sm text-f1-muted">{data.meta}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 min-[1360px]:grid-cols-[520px_minmax(0,1fr)] min-[1360px]:grid-rows-[auto_1fr] min-[1360px]:[grid-template-areas:'brief_pic'_'ask_pic']">
        <div className="min-w-0 min-[1360px]:[grid-area:brief]">
          <BriefingPanel intro={data.intro} lines={data.lines} />
        </div>
        {/* A flex column, so the picture can take the whole height of its grid area (picture-panel.tsx) */}
        <div className="min-w-0 min-[1360px]:flex min-[1360px]:flex-col min-[1360px]:[grid-area:pic]">
          <PicturePanel picture={data.picture} phase={data.phase} stale={stale} />
        </div>
        <div className="min-w-0 min-[1360px]:[grid-area:ask]">
          <AskPanel chips={data.chips} />
        </div>
      </div>
    </div>
  );
}
