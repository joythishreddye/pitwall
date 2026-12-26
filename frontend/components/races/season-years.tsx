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
          className="group h-11 w-[clamp(48px,3.4vw,65px)] min-w-11 py-1 max-[1080px]:w-[46px] max-[760px]:w-full max-[760px]:px-0.5 max-[760px]:py-[5px]"
        >
          {/* The plate carries the slant, so the link keeps its focus ring */}
          <span
            className={cn(
              "slant grid h-full place-items-center font-display text-[clamp(18px,1.18vw,23px)] leading-none font-semibold tabular-nums [--slant:7px] max-[450px]:text-[19px]",
              year === season ? "bg-map-ink text-white" : "text-map-soft group-hover:bg-map-line/25 group-hover:text-map-ink",
            )}
          >
            {year}
          </span>
        </Link>
      ))}
    </nav>
  );
}
