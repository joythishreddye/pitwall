"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import Link from "next/link";
import { CircuitMark } from "@/components/race/circuit-mark";
import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import { getTeamHexColor } from "@/lib/constants/teams";
import { takeOff } from "@/lib/race/glide";
import { bodyFont, displayFont, linesOf, widthOf } from "@/lib/races/measure";
import type { Hand } from "@/lib/races/drawing";
import type { SeasonRace } from "@/lib/races/season";
import { Out } from "./arrows";
import { Passing } from "./car";

/** The room the words have, and the window's width; null until the page is up in the browser. */
export interface Room {
  width: number;
  height: number;
  window: number;
}

/** Reads the words' room, again when it changes size and when a font arrives (words are measured to fit it). */
export function useRoom(box: RefObject<HTMLElement | null>): Room | null {
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom({ width: el.clientWidth, height: el.clientHeight, window: window.innerWidth });
    const watch = new ResizeObserver(read);
    watch.observe(el);
    document.fonts.addEventListener("loadingdone", read);
    return () => {
      watch.disconnect();
      document.fonts.removeEventListener("loadingdone", read);
    };
  }, [box]);
  return room;
}

/** A headline's width at 100px, in its own weight and letter spacing (-.035em). */
const wide = (text: string) => Math.max(1, widthOf(text, `800 100px ${displayFont()}`) - 3.5 * text.length);

/**
 * The title takes the width it's given on one line; a phone has it on two, the first beside the two cars when they're there,
 * and leaves the lines under it their room.
 */
function titleSize([a, b]: [string, string], under: string, { width, height, window }: Room, cars: boolean): number {
  if (window > 760) return Math.min(window * 0.069, height * 0.635, (width * 0.705 * 100) / wide(`${a} ${b}`.trim()));
  const lines = linesOf(under, width, `500 15px ${bodyFont()}`);
  return Math.min(55, height * 0.303, (height - 8 - lines * 19.5) / 1.96, (width * 98.5) / Math.max(wide(a), wide(b)), cars ? (width * 57) / wide(a) : Infinity);
}

function headlineSize(text: string, { width, height, window }: Room): number {
  if (window > 760) return Math.min(window * 0.068, height * 0.63, (width * (window > 1080 ? 0.643 : 0.603) * 100) / wide(text));
  return Math.min(45, window * 0.112, (width * 98) / wide(text));
}

/** A phone has two lines for a race's sentence: a long one takes a size less, to 12px at the least. */
function factSize(text: string, { width, window }: Room): number | undefined {
  if (window > 760) return undefined;
  const fits = (size: number) => linesOf(text, width * 0.985, `500 ${size}px ${bodyFont()}`) <= 2;
  return [14, 13].find(fits) ?? 12;
}

const VIEW = "absolute inset-x-0 top-0 bottom-[clamp(14px,2.4vh,28px)] min-w-0 max-[760px]:bottom-[9px]";
const BIG = "font-display transition-none leading-[.98] font-extrabold tracking-[-.035em] whitespace-nowrap";
const SUPPORT =
  "mt-3 text-[clamp(16px,1.07vw,20px)] leading-[1.35] font-medium text-map-soft max-[1080px]:mt-[9px] max-[1080px]:text-[16px] max-[760px]:mt-2 max-[760px]:text-[15px] max-[760px]:leading-[1.3]";

/** The season in a line: its races and changes of leader, what a loop is, and how to move. Or why it can't be shown. */
export function RestWords({
  title,
  under = "",
  room,
  hidden = false,
  cars = false,
  children,
}: {
  title: [string, string];
  /** The words of the lines under it, for the room they take */
  under?: string;
  room: Room | null;
  hidden?: boolean;
  /** Two cars crossing at the right */
  cars?: boolean;
  /** The line under it, and any way to try again */
  children: React.ReactNode;
}) {
  return (
    <div hidden={hidden} className={`${VIEW} flex items-center justify-between [&[hidden]]:hidden`}>
      <div className="w-[71%] min-w-0 max-[760px]:w-full">
        <h1 className={BIG} style={room ? { fontSize: titleSize(title, under, room, cars) } : { visibility: "hidden" }}>
          <span className="max-[760px]:block">{title[0]}</span> <span className="max-[760px]:block">{title[1]}</span>
        </h1>
        <div className={SUPPORT}>{children}</div>
      </div>
      {cars ? <Passing className="max-h-[145px] w-[26%] overflow-visible max-[760px]:absolute max-[760px]:top-2 max-[760px]:right-0 max-[760px]:max-h-[58px] max-[760px]:w-[38%]" /> : null}
    </div>
  );
}

/** The race under the hand: how it was won, a sentence from its laps, and the lap the car is on. Its name goes to its page. */
export function RaceWords({ of: it, hand, room, note }: {
  of: SeasonRace;
  hand: Hand;
  room: Room | null;
  /** Said instead of the race's own sentence (how long is left to the next one) */
  note?: React.ReactNode;
}) {
  const { race, line, headline, fact, day } = it;
  const meta = getCircuitMeta(race.circuit.name);
  const { spell, lap } = hand;
  // Measured once a race, not once a lap
  const sizes = useMemo(() => (room ? { headline: headlineSize(headline, room), fact: factSize(fact, room) } : null), [headline, fact, room]);
  return (
    <div className={`${VIEW} grid grid-cols-[minmax(0,65%)_minmax(0,32%)] items-center justify-between max-[1080px]:grid-cols-[minmax(0,61%)_minmax(0,36%)] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,1fr)_62px] max-[760px]:items-start max-[760px]:pt-1.5 max-[560px]:grid-rows-[minmax(0,1fr)_65px]`}>
      <div className="min-w-0">
        <h2 className={BIG} style={sizes ? { fontSize: sizes.headline } : undefined}>
          {headline}
        </h2>
        <p
          className={`${SUPPORT} max-[760px]:mt-[5px] max-[760px]:text-[14px] max-[760px]:leading-[1.28]`}
          style={sizes && !note ? { fontSize: sizes.fact } : undefined}
        >
          {note ?? fact}
        </p>
      </div>
      <Link
        href={`/races/${race.id}`}
        // A hand crosses many races on its way to one: a page is fetched when it's asked for
        prefetch={false}
        // The race's name on the line is the same link, and the one Tab goes to
        tabIndex={-1}
        data-opens={race.id}
        onClick={(e) => takeOff(race.id, e.currentTarget.querySelector<SVGSVGElement>("[data-track]"), e)}
        aria-label={`Open the ${race.season} ${race.name}`}
        className="group flex min-h-[60px] min-w-0 items-center justify-end gap-[clamp(14px,1.15vw,25px)] max-[900px]:justify-start max-[760px]:min-h-11 max-[760px]:w-full max-[760px]:gap-2.5 max-[760px]:self-center max-[450px]:gap-2"
      >
        {meta ? (
          <CircuitMark
            circuit={circuitPaths[meta.key]}
            className="h-auto max-h-[113px] w-[clamp(76px,6.8vw,134px)] flex-none overflow-visible max-[1080px]:w-[75px] max-[900px]:hidden max-[760px]:block max-[760px]:max-h-[52px] max-[760px]:w-[54px] max-[560px]:w-[45px] max-[450px]:w-10 max-[375px]:hidden"
          />
        ) : null}
        <span className="block max-w-[395px] min-w-0 flex-1 max-[760px]:grid max-[760px]:max-w-none max-[760px]:grid-cols-[minmax(0,1fr)_145px] max-[760px]:items-center max-[760px]:gap-x-3 max-[560px]:grid-cols-[minmax(0,1fr)_128px] max-[560px]:gap-x-[9px] max-[450px]:grid-cols-[minmax(0,1fr)_122px] max-[450px]:gap-x-2">
          <span className="block text-[clamp(14px,.9vw,17px)] leading-[1.2] font-medium text-map-soft max-[900px]:text-[13px] max-[760px]:mb-[3px] max-[560px]:text-[12px]">
            Round {race.round} · {race.circuit.location ?? race.circuit.name} · {day}
          </span>
          <span className="mt-1.5 mb-2.5 flex min-w-0 items-center gap-2.5 max-[900px]:gap-1.5 max-[760px]:m-0 max-[760px]:gap-[5px]">
            <span className="min-w-0 font-display text-[clamp(25px,2.05vw,40px)] leading-[1.02] font-extrabold tracking-[-.02em] wrap-anywhere max-[760px]:text-[22px] max-[560px]:text-[21px] max-[450px]:text-[20px] max-[375px]:text-[19px]">
              {race.name}
            </span>
            <Out className="size-[21px] flex-none transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 max-[900px]:size-[17px] max-[760px]:size-[15px]" />
          </span>
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-[.26em] gap-y-0.5 text-[clamp(14px,.92vw,17px)] leading-[1.25] font-medium text-map-soft tabular-nums max-[900px]:text-[13px] max-[760px]:col-start-2 max-[760px]:row-span-2 max-[760px]:row-start-1 max-[760px]:block max-[560px]:text-[12px]">
            {line && spell ? (
              <>
                <span className="inline-flex items-center gap-2 whitespace-nowrap max-[760px]:gap-[5px]">
                  <i
                    aria-hidden="true"
                    className="size-3 flex-none rounded-full border-[1.5px] border-map-ink max-[760px]:size-2.5"
                    style={{ background: getTeamHexColor(spell.team) }}
                  />
                  On lap {lap} of {line.laps},
                </span>{" "}
                <span className="text-map-ink max-[760px]:mt-[3px] max-[760px]:block">{spell.last} was in front.</span>
              </>
            ) : (
              <span>{it.state === "run" ? "See the full result" : "See the race's page"}</span>
            )}
          </span>
        </span>
      </Link>
    </div>
  );
}
