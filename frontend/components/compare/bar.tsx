"use client";

import { useMemo } from "react";
import Link from "next/link";
import { compareAddress, type Pair } from "@/lib/compare/address";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { useSeasons } from "@/lib/hooks/use-races";
import { FIRST_SEASON, seasonIn, standingsAddress } from "@/lib/standings/address";
import { cn } from "@/lib/utils";

const SEASONS = Array.from({ length: CURRENT_SEASON - FIRST_SEASON + 1 }, (_, i) => FIRST_SEASON + i);

/** A step's number, in a disc like the ones on the scales */
export const Step = ({ n, className }: { n: number; className?: string }) => (
  <i
    className={cn(
      "mr-[9px] inline-grid size-6 place-items-center rounded-full bg-map-ink align-[1px] font-display text-[16px] leading-none font-extrabold text-white not-italic max-[1181px]:mr-1.5 max-[1181px]:size-5 max-[1181px]:text-[14px]",
      className,
    )}
  >
    {n}
  </i>
);

/** The first step: a season, with the same two drivers on the scales if they both raced in it. */
export function Bar({ season, pair }: { season: number | null; pair: Pair | null }) {
  const { data } = useSeasons();
  const years = useMemo(() => [...new Set([...SEASONS, ...(data ?? []).map((s) => s.year)])].sort((a, b) => a - b), [data]);
  // A tenth season, once its races are listed, has the others stand closer, and in two rows on a phone
  const tenth = years.length > 9;
  return (
    <div className="pointer-events-none relative z-2 flex min-h-11 items-center px-(--edge) max-[761px]:px-0">
      <b
        aria-hidden="true"
        className="mr-5 text-[18px] leading-[1.3] font-semibold whitespace-nowrap max-[1501px]:text-[16px] max-[1181px]:text-[14px] max-[1000px]:hidden"
      >
        <Step n={1} />
        Pick a season
      </b>
      <nav aria-label="Seasons" className={cn("pointer-events-auto flex max-[761px]:w-full", tenth && "max-[761px]:grid max-[761px]:grid-cols-5")}>
        {years.map((year) => {
          const address = compareAddress(year, pair);
          return (
            <Link
              key={year}
              href={address}
              prefetch={false}
              scroll={false}
              onNavigate={(e) => {
                e.preventDefault();
                // The address is a moment ahead of the page: a second press in that moment isn't another step for Back
                if (year !== seasonIn(new URLSearchParams(window.location.search).get("season"))) window.history.pushState(null, "", address);
              }}
              aria-current={year === season ? "page" : undefined}
              className={cn(
                "relative grid h-11 place-items-center px-3.5 font-display text-[24px] leading-none font-semibold max-[901px]:px-2 max-[761px]:min-w-0 max-[761px]:flex-1 max-[761px]:px-0 max-[761px]:text-[18px]",
                tenth && "max-[1181px]:px-2.5 max-[901px]:px-[5px] max-[761px]:px-0",
                year === season ? "text-white" : "text-map-soft hover:text-map-ink",
              )}
            >
              <span className={cn("relative -mx-2 px-[11px] py-1.5 max-[761px]:mx-0 max-[761px]:px-[5px] max-[381px]:px-[3px]", year === season && "slant bg-map-ink [--slant:6px]")}>
                {year}
              </span>
            </Link>
          );
        })}
      </nav>
      {season === null ? null : (
        <Link
          href={standingsAddress(season)}
          prefetch={false}
          className="group pointer-events-auto ml-auto flex h-11 items-center gap-3.5 font-display text-[19px] leading-none font-semibold whitespace-nowrap max-[761px]:hidden"
        >
          <span className="group-hover:underline group-hover:underline-offset-4">Full standings</span>
          <Away className="h-5 w-[18px]" />
        </Link>
      )}
    </div>
  );
}

/** An arrow to another page */
export const Away = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 18 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" className={className}>
    <path d="M4 15 14 5M5.5 5H14v8.5" />
  </svg>
);
