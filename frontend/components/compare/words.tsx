"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { compareAddress } from "@/lib/compare/address";
import { NARROW } from "@/lib/compare/room";
import { driverWords, offersOf, pairWords, type Racer, type Two, type Words } from "@/lib/compare/words";
import { getTeamHexColor } from "@/lib/constants/teams";
import { useRoom } from "@/lib/hooks/use-room";
import { displayFont, widthOf } from "@/lib/races/measure";
import { count } from "@/lib/standings/season";
import type { Weighing } from "./board";

/** The headline and what's under it. On a big screen it's on one line, smaller for two long names. */
export function Verdict({ headline, children }: { headline: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const room = useRoom(box);
  let size: number | undefined;
  if (room && room.window > NARROW) {
    const most = Math.min(118, room.window * (room.window <= 1300 ? 0.054 : 0.0615));
    // Its letters stand a little closer than the font has them
    const wide = widthOf(headline, `800 100px ${displayFont()}`) / 100 - headline.length * 0.018;
    size = Math.min(most, (room.width - 1) / Math.max(1, wide));
  }
  return (
    <div ref={box} className="min-w-0 flex-auto">
      <h1
        style={size ? { fontSize: size } : undefined}
        className="min-h-[.95em] font-display text-[min(6.15vw,118px)] leading-[.95] font-extrabold tracking-[-.018em] whitespace-nowrap max-[1301px]:text-[min(5.4vw,118px)] max-[1181px]:text-[min(12vw,84px)] max-[1181px]:text-balance max-[1181px]:whitespace-normal max-[761px]:text-[44px]"
      >
        {headline}
      </h1>
      <div className="mt-2 text-[19px] leading-[1.45] font-medium text-map-soft max-[761px]:mt-1 max-[761px]:text-[15px] max-[761px]:leading-5">{children}</div>
    </div>
  );
}

const BOX = "h-[146px] flex-[0_0_440px] pt-2 max-[1501px]:flex-[0_0_360px] max-[1181px]:order-first max-[1181px]:h-32 max-[1181px]:w-full max-[1181px]:flex-none max-[761px]:h-28";
const OVER = "text-[16px] leading-5 font-medium text-map-soft max-[761px]:text-[14px] max-[761px]:leading-[18px]";
const BIG =
  "font-display text-[40px] leading-[46px] font-extrabold tracking-[-.005em] whitespace-nowrap max-[1501px]:text-[34px] max-[761px]:text-[30px] max-[761px]:leading-[34px]";
/** A finger's room round a link in these lines */
const ROOM = "relative after:absolute after:inset-x-0 after:-inset-y-1.5";
const LINE = "text-[16px] leading-[23px] font-medium max-[761px]:text-[14px] max-[761px]:leading-[19px]";

/** Their room, before there's a season to say anything about */
export const NoWords = () => <div aria-hidden="true" className={BOX} />;

/** What to do when there's no season to weigh: in the words' place, or under the headline on a small screen. */
export const WayOut = ({ children }: { children: React.ReactNode }) => (
  <div className="flex h-[146px] flex-[0_0_440px] items-start pt-7 max-[1501px]:flex-[0_0_360px] max-[1181px]:h-auto max-[1181px]:flex-none max-[1181px]:pt-0">{children}</div>
);

/** What the hand is on: a driver, a race on the dial, or two more pairs worth a look. */
export function HandWords({ weighing }: { weighing: Weighing }) {
  const { season, racers, view } = weighing;
  // The offered pair the keys are on. A mouse that goes on moving takes the words from under them, and they get it back
  const [keysOn, setKeysOn] = useState<Offer | null>(null);
  if (view.who !== null) {
    const racer = racers[view.who];
    return (
      <Lines words={driverWords(season, racers, racer)} colour={getTeamHexColor(racer.driver.team)}>
        {(name) => (
          <Link href={`/drivers/${racer.driver.ref}`} prefetch={false} data-his-name="" className={`${ROOM} hover:underline hover:decoration-[3px] hover:underline-offset-[5px]`}>
            {name}
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="ml-2.5 inline-block align-[2px]">
              <path d="M3 15 15 3M5 3h10v10" />
            </svg>
          </Link>
        )}
      </Lines>
    );
  }
  if (view.race !== null) return <Lines words={pairWords(season, racers[view.on[0]], racers[view.on[1]], view.race)} running />;
  return <Offers weighing={weighing} keysOn={keysOn} setKeysOn={setKeysOn} />;
}

function Lines({ words, colour, running = false, children }: { words: Words; colour?: string; running?: boolean; children?: (big: string) => React.ReactNode }) {
  return (
    // The dial says itself as it runs, so these don't say it again
    <div aria-live={running ? "off" : "polite"} className={BOX}>
      <p className={OVER}>
        {colour ? <span aria-hidden="true" style={{ background: colour }} className="mr-[7px] inline-block size-[11px] rounded-full border-[1.5px] border-map-ink align-[-1px]" /> : null}
        {words.over}
      </p>
      <p className={BIG}>{children ? children(words.big) : words.big}</p>
      <p className={LINE}>{words.under}</p>
      <p className={`${LINE} text-map-soft`}>{words.last}</p>
    </div>
  );
}

type Offer = "close" | "mates";

/** Two more pairs: a close one, and team-mates. */
function Offers({ weighing, keysOn, setKeysOn }: { weighing: Weighing; keysOn: Offer | null; setKeysOn: (offer: Offer | null) => void }) {
  const { season, racers, view, pairOf } = weighing;
  const { close, mates } = offersOf(racers, view.on);
  const gap = close ? racers[close[0]].driver.points - racers[close[1]].driver.points : 0;
  const races = `after ${count(season.tables.length, "race")}.`;
  const link = (offer: Offer, two: Two, className: string) => {
    const address = compareAddress(season.year, pairOf(two));
    return (
      <Link
        ref={(el) => {
          // Taken off the page it lost the focus without a blur, so it's still the keys' unless they've gone elsewhere since
          if (keysOn === offer && document.activeElement === document.body) el?.focus({ preventScroll: true });
        }}
        href={address}
        prefetch={false}
        scroll={false}
        data-offer=""
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setKeysOn(offer)}
        onBlur={() => setKeysOn(null)}
        // By the second press of a double one it's another pair's
        onClick={(e) => e.detail > 1 && e.preventDefault()}
        onNavigate={(e) => {
          e.preventDefault();
          window.history.pushState(null, "", address);
        }}
        className={className}
      >
        {names(racers, two)}
      </Link>
    );
  };
  return (
    <div aria-live="polite" className={BOX}>
      {close ? (
        <>
          <p className={OVER}>A close one</p>
          <p className={BIG}>{link("close", close, `${ROOM} hover:underline hover:decoration-[3px] hover:underline-offset-[5px]`)}</p>
          <p className={LINE}>{gap ? `${count(gap, "point")} apart ${races}` : `Level ${races}`}</p>
        </>
      ) : null}
      {mates ? (
        <p className={`${LINE} text-map-soft`}>
          {close ? "Or team-mates: " : "Team-mates: "}
          {link("mates", mates, "-my-[13px] inline-block py-[13px] font-semibold text-map-ink underline decoration-[1.5px] underline-offset-4")}.
        </p>
      ) : null}
    </div>
  );
}

const names = (racers: Racer[], [x, y]: Two) => `${racers[x].driver.last} and ${racers[y].driver.last}`;
