"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { Flag, type Drawing } from "@/lib/race/flag";
import { CarArt } from "./cars";

const END = "absolute z-2 flex flex-col items-start gap-1.5 whitespace-nowrap -translate-y-1/2 max-[760px]:translate-y-0 max-[760px]:flex-row max-[760px]:items-baseline max-[760px]:gap-[7px] group-[.gap]/star:flex-col-reverse group-[.gap]/star:gap-[5px] max-[760px]:group-[.gap]/star:flex-row-reverse group-[.bare]/star:hidden";
const END_NUMBER = "block font-display text-[clamp(38px,min(3.8vw,7.2vh),76px)] leading-[.86] font-extrabold tracking-[-.04em] tabular-nums group-[.gap]/star:text-[clamp(35px,3.25vw,63px)] max-[920px]:text-[42px] max-[760px]:text-[37px] max-[760px]:group-[.gap]/star:text-[37px] [&_sup]:relative [&_sup]:top-[.04em] [&_sup]:align-top [&_sup]:text-[.44em] [&_sup]:leading-none [&_sup]:tracking-[-.01em]";
const END_CAPTION = "text-[15px] leading-[1.18] font-semibold text-map-soft max-[920px]:text-[14px] max-[760px]:text-[13px]";
// A name stands in the split, or with "keyed" in the key under the flag
const NAME = "absolute z-3 flex -translate-1/2 items-center gap-[7px] text-[18px] leading-[1.1] font-semibold whitespace-nowrap max-[1120px]:gap-[5px] max-[1120px]:text-[15px] max-[760px]:gap-1 max-[760px]:text-[13px] group-[.keyed]/star:static group-[.keyed]/star:translate-0";
const SWATCH = "relative block h-2 w-[29px] flex-none rounded-[6px] bg-map-ink before:absolute before:rounded-[4px] before:content-[''] max-[1120px]:w-6 max-[760px]:h-1.5 max-[760px]:w-[18px]";

/**
 * The page's star: a chequered flag with a race drawn across it (lib/race/flag.ts does the drawing and the hand). Bare
 * cloth until there's a race. The parts are found by data-f, and the flag alone writes their words and places.
 */
export function Star({
  drawing,
  standIn = false,
  onLap,
}: {
  drawing: Drawing | null;
  /** The loading screen's: the page comes in beside it, so the flag's id is left to the page's own */
  standIn?: boolean;
  /** The lap under the hand (or at rest, the last), and whether a hand or an answer is moving through the race */
  onLap: (lap: number, exploring: boolean) => void;
}) {
  const star = useRef<HTMLDivElement>(null);
  const flag = useRef<Flag | null>(null);
  const report = useRef(onLap);
  useEffect(() => {
    report.current = onLap;
  }, [onLap]);

  useEffect(() => {
    if (!star.current) return;
    const it = new Flag(star.current, { onLap: (lap, exploring) => report.current(lap, exploring) });
    flag.current = it;
    return () => {
      flag.current = null;
      it.destroy();
    };
  }, []);
  useEffect(() => {
    flag.current?.show(drawing);
  }, [drawing]);

  // With no race the flag is only decoration, and one with nothing between its ends is a picture
  const role = !drawing ? undefined : drawing.race.ends ? "img" : "slider";
  const hand = role === "slider";
  return (
    <div
      ref={star}
      id={standIn ? undefined : "flag"}
      role={role}
      tabIndex={hand ? 0 : undefined}
      aria-hidden={drawing ? undefined : true}
      aria-orientation={hand ? "horizontal" : undefined}
      aria-valuenow={hand ? 0 : undefined}
      aria-describedby={hand ? "flag-keys" : undefined}
      // The ring sits against the box, not inside it, where it cut the words at both edges (globals.css has the 2px gap)
      className={cn(
        "group/star relative isolate min-h-0 focus-visible:outline-offset-0! [&>*]:pointer-events-none",
        hand && "cursor-ew-resize touch-pan-y touch-pinch-zoom select-none [-webkit-tap-highlight-color:transparent]",
      )}
    >
      <canvas data-f="picture" aria-hidden="true" className="absolute inset-0 z-0 block size-full" />

      <div data-f="left" aria-hidden="true" className={cn(END, "left-0 max-[760px]:top-auto! max-[760px]:bottom-[3.4%] max-[760px]:group-[.gap]/star:bottom-[1.8%]")}>
        <b data-f="left-number" className={END_NUMBER} />
        <small data-f="left-caption" className={END_CAPTION} />
      </div>
      <div
        data-f="right"
        aria-hidden="true"
        className={cn(
          END,
          "right-0 items-end max-[760px]:top-[2.6%]! max-[760px]:group-[.gap]/star:top-auto! max-[760px]:group-[.gap]/star:bottom-[1.8%] max-[760px]:group-[.exploring:not(.gap)]/star:invisible",
        )}
      >
        <b data-f="right-number" className={END_NUMBER} />
        <small data-f="right-caption" className={END_CAPTION} />
      </div>

      {[0, 1, 2].map((i) => (
        <div
          key={i}
          data-f="mark"
          aria-hidden="true"
          hidden
          className="absolute z-2 flex h-[26px] -translate-x-1/2 items-baseline gap-2 text-[15px] leading-6 font-medium whitespace-nowrap text-map-soft group-[.entering]/star:invisible group-[.exploring]/star:invisible group-[.gap]/star:invisible max-[1120px]:gap-[5px] max-[1120px]:text-[13px] max-[760px]:hidden [&_span]:tabular-nums [&_strong]:font-display [&_strong]:text-[20px] [&_strong]:leading-6 [&_strong]:font-semibold [&_strong]:tracking-[-.012em] [&_strong]:text-map-ink max-[1120px]:[&_strong]:text-[17px]"
        />
      ))}

      <div
        data-f="reading"
        aria-hidden="true"
        hidden
        className="absolute top-2.5 left-0 z-5 flex items-baseline justify-center gap-3 whitespace-nowrap tabular-nums will-change-transform group-[.gap]/star:top-[1.5%] group-[.gap]/star:left-1/2 group-[.gap]/star:-translate-x-1/2! group-[.gap]/star:transform-none! group-[.gap]/star:items-center group-[.gap]/star:gap-[15px] max-[1120px]:group-[.gap]/star:gap-2.5 max-[760px]:top-[11px] max-[760px]:gap-2 max-[760px]:group-[.gap]/star:top-[1.6%] max-[760px]:group-[.gap]/star:w-full max-[760px]:group-[.gap]/star:flex-wrap max-[760px]:group-[.gap]/star:gap-x-[7px] max-[760px]:group-[.gap]/star:gap-y-[3px]"
      >
        <span className="hidden items-center gap-2 border-r border-map-line text-[17px] leading-none font-semibold group-[.gap]/star:mr-[3px] group-[.gap]/star:inline-flex group-[.gap]/star:pr-[19px] max-[920px]:text-[15px] max-[920px]:group-[.gap]/star:mr-0 max-[920px]:group-[.gap]/star:pr-3 max-[760px]:gap-1 max-[760px]:text-[13px] max-[760px]:group-[.gap]/star:pr-2">
          <svg
            viewBox="0 0 24 26"
            className="h-6 w-[22px] fill-none stroke-current max-[760px]:h-[19px] max-[760px]:w-4"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 2h20M2 24h20M12 5v16M8 9l4-4 4 4M8 17l4 4 4-4" />
          </svg>
          Gap in seconds
        </span>
        <span
          data-f="reading-lap"
          className="text-[17px] leading-[1.2] font-semibold text-map-soft max-[1120px]:text-[15px] max-[760px]:text-[14px] max-[760px]:group-[.gap]/star:text-[13px]"
        />
        <strong
          data-f="reading-value"
          className="font-display text-[30px] leading-none font-extrabold tracking-[-.023em] group-[.gap]/star:text-[26px] max-[1120px]:text-[25px] max-[1120px]:group-[.gap]/star:text-[23px] max-[760px]:group-[.gap]/star:text-[20px]"
        />
        <span
          data-f="reading-amount"
          className="text-[16px] leading-[1.3] font-medium text-map-soft empty:hidden group-[.gap]/star:text-[18px] group-[.gap]/star:font-semibold group-[.gap]/star:text-map-ink max-[1120px]:text-[14px] max-[1120px]:group-[.gap]/star:text-[16px] max-[760px]:group-[.gap]/star:text-[14px]"
        />
      </div>

      {/* Under a split too thin for them, the names are one line below the cloth, the first car's on the left */}
      <div className="contents group-[.keyed]/star:absolute group-[.keyed]/star:inset-x-0 group-[.keyed]/star:bottom-[2.5%] group-[.keyed]/star:flex group-[.keyed]/star:h-[22px] group-[.keyed]/star:flex-row-reverse group-[.keyed]/star:items-center group-[.keyed]/star:justify-center group-[.keyed]/star:gap-[22px] max-[760px]:group-[.keyed]/star:bottom-[1.8%] max-[760px]:group-[.keyed]/star:h-auto max-[760px]:group-[.keyed]/star:gap-3.5">
        <div data-f="name-b" aria-hidden="true" hidden className={NAME}>
          <i
            className={cn(
              SWATCH,
              "before:inset-x-0.5 before:inset-y-[3px] before:bg-[repeating-linear-gradient(90deg,var(--color-map-chalk)_0_5px,transparent_5px_9px)] max-[760px]:before:inset-0.5",
            )}
          />{" "}
        </div>
        <div data-f="name-a" aria-hidden="true" hidden className={NAME}>
          <i className={cn(SWATCH, "before:inset-0.5 before:bg-(--team) max-[760px]:before:inset-[1.5px]")} />{" "}
        </div>
      </div>

      {hand ? (
        <div
          aria-hidden="true"
          className="absolute right-0 bottom-[12.5%] z-3 flex items-center gap-3 text-[17px] leading-tight font-medium whitespace-nowrap text-map-soft group-[.exploring]/star:invisible group-[.gap]/star:bottom-[2.5%] max-[1120px]:gap-2 max-[1120px]:text-[15px] max-[760px]:bottom-[4.2%] max-[760px]:gap-[7px] max-[760px]:text-[14px] max-[760px]:group-[.gap]/star:hidden"
        >
          <svg
            viewBox="0 0 44 22"
            className="h-[22px] w-[43px] flex-none fill-none stroke-current max-[1120px]:w-[34px] max-[760px]:h-[17px] max-[760px]:w-[30px]"
            strokeWidth="1.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d="M2 11h40M9 4l-7 7 7 7M35 4l7 7-7 7" />
          </svg>
          <span className="pointer-coarse:hidden max-[760px]:hidden">Move across the flag</span>
          <span className="hidden pointer-coarse:inline max-[760px]:inline">Swipe the flag</span>
        </div>
      ) : null}

      <CarArt
        data-f="car"
        className="absolute top-0 left-0 z-4 h-auto w-[115px] origin-center overflow-visible text-(--team) will-change-transform group-[.bare]/star:hidden"
      />
      {hand ? (
        <p id="flag-keys" className="sr-only">
          Use the arrow keys to move a lap, Page Up and Page Down for five, Home and End for either end.
        </p>
      ) : null}
    </div>
  );
}
