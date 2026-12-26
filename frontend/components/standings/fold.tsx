"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Down } from "@/components/races/arrows";
import { JumpLink } from "@/components/ui/jump-link";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { useSeasons } from "@/lib/hooks/use-races";
import { FIRST_SEASON, seasonIn, standingsAddress } from "@/lib/standings/address";
import { cn } from "@/lib/utils";
import type { Hand } from "./star";
import { WayToCompare } from "./way";

const SEASONS = Array.from({ length: CURRENT_SEASON - FIRST_SEASON + 1 }, (_, i) => FIRST_SEASON + i);

const WAY = "inline-flex min-h-11 items-center justify-center gap-3 font-display text-[18px] leading-none font-semibold whitespace-nowrap";

/**
 * The first window: the seasons, the car in its air over the season's scale, then the headline and the driver shown.
 * It fills the screen under the top bar; on a phone and a tablet the names come last, in rows, and it's as tall as they need.
 */
export function Fold({ season, hand, onAgain, children }: { season: number | null; hand: Hand | null; onAgain?: () => void; children: React.ReactNode }) {
  const { data } = useSeasons();
  const years = useMemo(() => [...new Set([...SEASONS, ...(data ?? []).map((s) => s.year)])].sort((a, b) => a - b), [data]);
  return (
    <section
      aria-label={season ? `The ${season} standings` : "The standings"}
      className="relative grid h-[calc(max(830px,100svh)-70px)] grid-cols-[minmax(0,1fr)_clamp(350px,25vw,500px)] grid-rows-[52px_minmax(0,1fr)_clamp(132px,calc(100svh-768px),198px)] gap-x-[clamp(20px,2vw,42px)] overflow-x-clip px-(--edge) [--rail:clamp(162px,10.8vw,226px)] min-[1001px]:pointer-coarse:h-[calc(max(900px,100svh)-70px)] low:h-[calc(max(720px,100svh)-70px)] low:grid-rows-[46px_minmax(0,1fr)_124px] max-[1351px]:grid-cols-[minmax(0,1fr)_315px] max-[1351px]:[--rail:148px] max-[1001px]:h-auto max-[1001px]:min-h-[calc(100svh-70px)] max-[1001px]:grid-cols-[minmax(0,1fr)] max-[1001px]:grid-rows-[52px_auto_minmax(250px,1fr)_76px_auto_auto] max-[1001px]:gap-x-0 max-[760px]:min-h-[calc(100svh-58px)] max-[760px]:grid-rows-[auto_auto_minmax(170px,1fr)_72px_auto_auto]"
    >
      <div className="col-span-full row-start-1 flex min-w-0 items-center gap-[clamp(10px,1.25vw,24px)] max-[1001px]:order-1 max-[1001px]:row-start-auto max-[1001px]:gap-[15px] max-[760px]:block">
        <Years years={years} season={season} onAgain={onAgain} />
        {hand ? (
          <div className="ml-auto flex max-[760px]:absolute max-[760px]:-top-[51px] max-[760px]:right-[62px] max-[760px]:z-6">
            <WayToCompare hand={hand} className={`${WAY} relative mr-[26px] pr-[26px] after:absolute after:right-0 after:h-5 after:border-l after:border-map-line`} />
            {/* A phone has it in the top bar, beside the menu */}
            <JumpLink href="#list" className={`group ${WAY} max-[1001px]:gap-[7px] max-[1001px]:text-[17px] max-[760px]:gap-2`}>
              <span className="group-hover:underline group-hover:underline-offset-4">Full standings</span>
              <Down className="size-[22px] max-[760px]:size-5" />
            </JumpLink>
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** Every season, one press away. The address changes at once and the page with it; nothing is asked of the server. The open one begins afresh. */
function Years({ years, season, onAgain }: { years: number[]; season: number | null; onAgain?: () => void }) {
  return (
    <nav
      aria-label="Seasons"
      className="flex min-w-0 items-center gap-[clamp(5px,.87vw,17px)] max-[1001px]:gap-[5px] max-[760px]:grid max-[760px]:grid-cols-5 max-[760px]:gap-0"
    >
      <span
        aria-hidden="true"
        className="mr-[calc(3px+clamp(10px,1.25vw,24px)-clamp(5px,.87vw,17px))] text-[15px] leading-none font-medium text-map-soft max-[1001px]:mr-[13px] max-[1001px]:text-[14px] max-[760px]:m-0 max-[760px]:grid max-[760px]:h-11 max-[760px]:place-items-center max-[760px]:text-[13px]"
      >
        Season
      </span>
      {years.map((year) => (
        <Link
          key={year}
          href={standingsAddress(year)}
          prefetch={false}
          scroll={false}
          // By the second press of a double one it's the open season's, which would lose the race it was left on
          onClick={(e) => e.detail > 1 && e.preventDefault()}
          onNavigate={(e) => {
            e.preventDefault();
            // The address is a moment ahead of the page: a second press in that moment isn't another step for Back
            const here = year === seasonIn(new URLSearchParams(window.location.search).get("season"));
            window.history[here ? "replaceState" : "pushState"](null, "", standingsAddress(year));
            if (here && year === season) onAgain?.();
          }}
          aria-current={year === season ? "page" : undefined}
          className="group h-11 min-w-[clamp(49px,3.6vw,69px)] py-1 max-[1001px]:min-w-[46px] max-[760px]:min-w-0 max-[760px]:px-1 max-[760px]:py-[5px]"
        >
          {/* The plate carries the slant, so the link keeps its focus ring; where the years stand close it's wider than its link, clear of its digits */}
          <span
            className={cn(
              "slant grid h-full place-items-center font-display text-[clamp(21px,1.25vw,25px)] leading-none tabular-nums [--slant:7px] max-[1001px]:text-[20px]",
              year === season ? "bg-map-ink font-extrabold text-white min-[760px]:max-[1700px]:-mx-1" : "font-semibold text-map-soft group-hover:bg-map-ink/8 group-hover:text-map-ink",
            )}
          >
            {year}
          </span>
        </Link>
      ))}
    </nav>
  );
}
