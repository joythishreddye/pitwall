"use client";

import { memo, useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Field } from "@/lib/race/field";
import type { Result, Row } from "@/lib/race/result";
import { CarArt } from "./cars";
import { JUMP, JUMP_ICON } from "./race-bar";
import { Ribbon } from "./ribbon";

/**
 * The list's columns: place, driver and team, and the numbers. The lines and the cars stand to its left; under 900px
 * there's no room for that, so they go above it and each row draws its own car.
 */
const GRID =
  "grid grid-cols-[46px_minmax(0,1fr)_48%] items-center gap-x-2.5 min-[901px]:ml-[calc(var(--chart)+14px)] max-[900px]:grid-cols-[46px_68px_minmax(0,1fr)_39%]";
const NUMBERS =
  "grid grid-cols-[.6fr_1.5fr_.75fr_1.2fr] items-baseline text-right text-[16px] leading-[1.2] font-medium tracking-[-.01em] tabular-nums max-[1120px]:text-[14px] min-[901px]:max-[1120px]:items-center max-[900px]:grid-cols-[.55fr_1.75fr_.7fr_1.1fr] max-[900px]:text-[15px]";

/**
 * Every car's race: its line runs into its own row, with the car itself at the end of it. A hand on the lines drives
 * all the cars back to that lap (lib/race/field.ts); the list beside it is the official result, as a table.
 */
export const FullResult = memo(function FullResult({ result, lit }: { result: Result; lit: string }) {
  const field = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const { race, colours, lastColumn } = result;
  useEffect(() => {
    if (!field.current || !rows.current) return;
    const it = new Field(field.current, { race, colour: (car) => colours[car.code], lit, rows: rows.current });
    return () => it.destroy();
  }, [race, colours, lit]);

  const columns = ["Start", "Time / gap", "Points", lastColumn];
  const hand = !race.ends;
  return (
    <section
      id="result"
      aria-labelledby="result-title"
      className="px-[clamp(16px,3vw,44px)] pt-[clamp(14px,1.9vh,24px)] max-[760px]:px-4 max-[760px]:pt-[22px]"
    >
      <div className="flex min-h-[clamp(60px,7.4vh,78px)] items-center justify-between gap-[clamp(20px,3vw,58px)] max-[760px]:min-h-[70px] max-[760px]:gap-3.5 max-[370px]:gap-2.5">
        <h2
          id="result-title"
          className="flex-none font-display text-[clamp(46px,3.7vw,70px)] leading-[.96] font-extrabold tracking-[-.027em] max-[640px]:text-[43px] max-[370px]:text-[38px]"
        >
          Full result
        </h2>
        <Ribbon />
        <a href="#top" className={cn(JUMP, "max-[640px]:text-[13px]")}>
          <span className="group-hover:underline group-hover:underline-offset-4">Back to the race</span>
          <ArrowUp className={JUMP_ICON} strokeWidth={1.9} aria-hidden="true" />
        </a>
      </div>

      <div className="relative [--chart:47%] [--labels:42px] [--rh:clamp(33px,calc((100svh-150px)/22),46px)] max-[1120px]:[--chart:38%] max-[900px]:[--rh:44px]">
        <div
          ref={field}
          role={hand ? "slider" : "img"}
          tabIndex={hand ? 0 : undefined}
          aria-label={hand ? "All the cars, lap by lap" : "Every car's start joined to its finish"}
          aria-orientation={hand ? "horizontal" : undefined}
          aria-valuemin={hand ? 0 : undefined}
          aria-valuemax={hand ? race.laps : undefined}
          aria-valuenow={hand ? race.laps : undefined}
          className={cn(
            "absolute inset-y-0 left-0 w-(--chart) max-[900px]:relative max-[900px]:mt-1.5 max-[900px]:h-[560px] max-[900px]:w-full max-[760px]:h-[432px] [&>*]:pointer-events-none",
            hand && "cursor-ew-resize touch-pan-y touch-pinch-zoom select-none",
          )}
        >
          <canvas data-f="lines" aria-hidden="true" className="absolute inset-0 size-full" />
          {/* The leader last, so it's drawn over the rest */}
          {[...race.cars].reverse().map((car) => (
            <CarArt
              key={car.code}
              data-car={car.code}
              colour={colours[car.code]}
              className="absolute top-0 left-0 h-auto overflow-visible will-change-transform"
            />
          ))}
          <div
            data-f="tag"
            aria-hidden="true"
            hidden
            className="absolute top-0 left-0 z-4 flex items-baseline gap-2 bg-map-chalk px-[9px] pt-[3px] pb-1 whitespace-nowrap tabular-nums max-[760px]:gap-1.5 max-[760px]:px-1.5 max-[760px]:pt-0.5 max-[760px]:pb-[3px]"
          >
            <strong className="font-display text-[21px] leading-[1.1] font-semibold tracking-[-.01em] max-[760px]:text-[17px]" />
            <b className="font-display text-[21px] leading-[1.1] font-extrabold max-[760px]:text-[17px]" />
            <span className="text-[15px] leading-[1.1] font-medium text-map-soft max-[760px]:text-[13px]" />
          </div>
        </div>

        <div role="table" aria-labelledby="result-title" aria-rowcount={result.rows.length + 1}>
          <div role="rowgroup" className="max-[760px]:sr-only">
            <div
              role="row"
              className={cn(GRID, "h-(--labels) items-end pb-2.5 text-[13px] leading-[1.2] font-semibold text-map-soft")}
            >
              <span role="columnheader" className="sr-only">
                Place
              </span>
              <span role="columnheader" className="col-span-2 max-[900px]:col-span-3">
                <span aria-hidden="true">Place, driver and team</span>
                <span className="sr-only">Driver and team</span>
              </span>
              <span role="presentation" className={cn(NUMBERS, "text-[13px] font-semibold tracking-normal max-[1120px]:text-[13px] max-[900px]:text-[13px]")}>
                {columns.map((name) => (
                  <span key={name} role="columnheader">
                    {name}
                  </span>
                ))}
              </span>
            </div>
          </div>
          <div ref={rows} role="rowgroup" className="relative z-0 max-[760px]:mt-3.5">
            {result.rows.map((row) => (
              <ResultRow key={row.code} row={row} colour={colours[row.code]} columns={columns} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
});

function ResultRow({ row, colour, columns }: { row: Row; colour: string; columns: string[] }) {
  const numbers = [row.start, row.time, row.points, row.last];
  return (
    <div
      role="row"
      data-code={row.code}
      className={cn(
        GRID,
        "relative h-(--rh) after:absolute after:right-0 after:bottom-0 after:left-14 after:h-px after:bg-map-line/60 last:after:hidden",
        "[&.lit]:before:absolute [&.lit]:before:-inset-y-0 [&.lit]:before:-right-2.5 [&.lit]:before:-left-1.5 [&.lit]:before:-z-1 [&.lit]:before:bg-map-paper",
        "max-[760px]:h-auto max-[760px]:grid-cols-[42px_73px_minmax(0,1fr)] max-[760px]:gap-x-2 max-[760px]:gap-y-[11px] max-[760px]:border-t max-[760px]:border-map-line max-[760px]:py-3.5 max-[760px]:after:hidden",
      )}
    >
      <span
        role="cell"
        className="font-display text-[clamp(24px,calc(var(--rh)*.78),34px)] leading-[.95] font-extrabold tracking-[-.02em] tabular-nums max-[760px]:text-[36px]"
      >
        {row.place}
      </span>
      <CarArt colour={colour} className="hidden h-[30px] w-[68px] max-[900px]:block max-[760px]:h-[42px]" />
      <span
        role="cell"
        // A team with no room beside a long name wraps to a line that's cut off, so it shows whole or not at all; a screen
        // reader always has it
        className="flex h-(--rh) min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-3 overflow-clip whitespace-nowrap [overflow-clip-margin:6px] max-[760px]:h-auto max-[760px]:flex-col max-[760px]:flex-nowrap max-[760px]:items-start max-[760px]:gap-[3px] max-[760px]:overflow-visible"
      >
        <Link
          href={row.href}
          // 22 of them at once: a page is fetched when its driver is asked for
          prefetch={false}
          className="flex h-(--rh) items-center font-display text-[clamp(20px,calc(var(--rh)*.66),29px)] leading-none font-semibold tracking-[-.009em] hover:underline hover:underline-offset-4 max-[760px]:-my-2 max-[760px]:h-11 max-[760px]:text-[23px]"
        >
          {row.name}
        </Link>
        <small className="text-[14px] leading-none font-medium text-map-soft min-[901px]:max-[1120px]:sr-only max-[760px]:text-[13px]">
          {row.team}
        </small>
      </span>
      <span
        role="presentation"
        className={cn(
          NUMBERS,
          "max-[760px]:col-span-3 max-[760px]:grid-cols-[.9fr_1.65fr_.85fr_1.25fr] max-[760px]:text-left max-[760px]:text-[15px]",
        )}
      >
        {numbers.map((text, i) => (
          <span
            key={columns[i]}
            role="cell"
            className={cn(
              "min-w-0 whitespace-nowrap",
              i === 1 && "truncate font-semibold",
              // The longest reasons for no time ("Collision damage") are wider than any time
              i === 1 &&
                text.length > 13 &&
                "text-[max(13px,.86em)] tracking-[-.02em] min-[901px]:max-[1120px]:leading-[1.05] min-[901px]:max-[1120px]:whitespace-normal",
              i === 3 && "max-[760px]:text-right",
              i === 3 && row.fastest && "font-bold",
            )}
          >
            <small aria-hidden="true" className="mb-[3px] hidden text-[12px] leading-[1.3] font-medium text-map-soft max-[760px]:block">
              {columns[i]}
            </small>
            {text}
            {i === 3 && row.fastest ? <span className="sr-only"> (the race&apos;s fastest lap)</span> : null}
          </span>
        ))}
      </span>
    </div>
  );
}
