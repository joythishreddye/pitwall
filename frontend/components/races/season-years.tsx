"use client";

import Link from "next/link";
import { cn } from "@/lib/utils";

/** Every season, one press away. The address changes at once and the page with it; nothing is asked of the server. */
export function SeasonYears({ years, season }: { years: number[]; season: number | null }) {
  return (
    <nav
      aria-label="Seasons"
      className="flex min-w-0 items-center gap-[clamp(3px,.55vw,11px)] max-[900px]:gap-0.5 max-[760px]:grid max-[760px]:grid-cols-[repeat(auto-fit,minmax(44px,1fr))] max-[760px]:gap-0 max-[450px]:grid-cols-5"
    >
      <span
        aria-hidden="true"
        className="mr-3 text-[15px] leading-none font-medium text-map-soft max-[1080px]:mr-1 max-[900px]:hidden max-[450px]:mr-0 max-[450px]:flex max-[450px]:h-11 max-[450px]:items-center max-[450px]:justify-center max-[450px]:text-[13px]"
      >
        Season
      </span>
      {years.map((year) => (
        <Link
          key={year}
          href={`/races?season=${year}`}
          prefetch={false}
          scroll={false}
          onNavigate={(e) => {
            e.preventDefault();
            if (year !== season) window.history.pushState(null, "", `/races?season=${year}`);
          }}
          aria-current={year === season ? "page" : undefined}
          className={cn(
            "relative isolate grid h-11 w-[clamp(48px,3.4vw,65px)] min-w-11 place-items-center font-display text-[clamp(18px,1.18vw,23px)] leading-none font-semibold text-map-soft tabular-nums hover:text-map-ink max-[1080px]:w-[46px] max-[760px]:w-full max-[450px]:text-[19px]",
            // The slanted plate behind the season shown; the link itself keeps its focus ring
            "before:absolute before:inset-x-0 before:inset-y-1 before:-z-1 before:[clip-path:polygon(7px_0,100%_0,calc(100%-7px)_100%,0_100%)] before:content-[''] hover:before:bg-[#d6d9da] max-[760px]:before:inset-x-0.5 max-[760px]:before:inset-y-[5px]",
            "aria-[current=page]:text-white aria-[current=page]:before:bg-map-ink",
          )}
        >
          {year}
        </Link>
      ))}
    </nav>
  );
}
