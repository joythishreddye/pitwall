"use client";

import { useRef } from "react";
import Link from "next/link";
import { useRoom, type Room } from "@/lib/hooks/use-room";
import { displayFont, widthOf } from "@/lib/races/measure";
import { ordinal } from "@/lib/race/story";
import { layoutOf } from "@/lib/standings/air";
import { count, factOf, fullName, shortTeam, teamName } from "@/lib/standings/season";
import { Helmet } from "./drawings";
import type { Hand } from "./star";
import { WayUnderDriver } from "./way";

/** The headline fills its line: a phone has it on two, both the size the longer one takes. */
function headlineSize([a, b]: [string, string], { width, height, window }: Room, share: number): number {
  const layout = layoutOf(window);
  const phone = layout === "phone";
  const spacing = phone ? 3.1 : 3.8;
  const wide = (text: string) => widthOf(text, `800 100px ${displayFont()}`) - (text.length - 1) * spacing;
  const most = phone ? Math.min(55, window * 0.142) : layout === "tablet" ? 79 : Math.min(136, height * share);
  return Math.min(most, ((width - 3) * 100) / Math.max(1, phone ? Math.max(wide(a), wide(b)) : wide(`${a} ${b}`.trim())));
}

/**
 * What the championship came to after the race under the hand, or why there's nothing to say. On a phone and a tablet it
 * and the driver's corner stand round the car, so each keeps the room its longest words take and the car never moves.
 */
export function Story({ headline, more = false, children }: {
  headline: [string, string];
  /** Under it stands more than one line */
  more?: boolean;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const room = useRoom(box);
  return (
    <section
      ref={box}
      aria-label="The championship"
      className="row-start-3 flex min-w-0 flex-col justify-center self-stretch pb-2.5 low:pb-1 max-[1001px]:order-2 max-[1001px]:row-start-auto max-[1001px]:min-h-[127px] max-[1001px]:pt-3.5 max-[1001px]:pb-2 max-[760px]:min-h-[154px] max-[760px]:pt-[7px] max-[760px]:pb-1"
    >
      <h1
        className="font-display leading-[.95] font-extrabold tracking-[-.038em] whitespace-nowrap max-[760px]:leading-[.92] max-[760px]:tracking-[-.031em]"
        style={room ? { fontSize: headlineSize(headline, room, more ? 0.5 : 0.7) } : { visibility: "hidden" }}
      >
        <span className="max-[760px]:block">{headline[0]}</span> <span className="max-[760px]:block">{headline[1]}</span>
      </h1>
      <div className="mt-[clamp(9px,1.35vh,14px)] text-[clamp(16px,1.06vw,21px)] leading-[1.22] font-medium text-map-soft max-[1351px]:text-[15px] low:mt-[7px] max-[1001px]:mt-2.5 max-[1001px]:text-[16px] max-[760px]:mt-[7px] max-[760px]:min-h-[34px] max-[760px]:text-[14px] max-[760px]:leading-[1.2] max-[360px]:text-[13px]">
        {children}
      </div>
    </section>
  );
}

/** The driver shown: his helmet, his place and points by then, and one true thing about him. His name goes to his page. */
export function DriverCorner({ hand }: { hand: Hand }) {
  const { season, race, shown } = hand;
  const { driver, place, points, wins, team } = shown;
  return (
    <section
      aria-label="The driver shown"
      className="col-start-2 row-start-3 flex min-w-0 items-center gap-[clamp(10px,1vw,20px)] self-stretch pb-1.5 max-[1351px]:gap-2 max-[1001px]:order-5 max-[1001px]:col-start-1 max-[1001px]:row-start-auto max-[1001px]:min-h-[98px] max-[1001px]:justify-center max-[1001px]:gap-4 max-[1001px]:pt-1 max-[1001px]:pb-[18px] max-[760px]:min-h-[86px] max-[760px]:pt-[22px] max-[760px]:justify-start max-[760px]:gap-3"
    >
      <Helmet className="h-auto w-[clamp(65px,5.1vw,99px)] flex-none overflow-visible max-[1351px]:w-[60px] max-[1001px]:w-20 max-[760px]:w-[65px] max-[360px]:w-[50px]" />
      <div className="min-w-0 flex-1 max-[1001px]:min-w-[270px] max-[1001px]:flex-initial max-[760px]:min-w-0 max-[760px]:flex-1">
        <Link
          href={`/drivers/${driver.ref}`}
          prefetch={false}
          data-his-name=""
          onFocus={(e) => e.currentTarget.matches(":focus-visible") && hand.look(driver.ref, "keys")}
          onBlur={() => hand.look(null, "keys")}
          className="group -my-[11px] inline-flex max-w-full items-baseline gap-[9px] py-[11px] font-display text-[clamp(26px,1.84vw,37px)] leading-none font-extrabold tracking-[-.015em] whitespace-nowrap max-[1351px]:text-[25px] max-[1001px]:text-[30px] max-[760px]:gap-1.5 max-[760px]:text-[26px] max-[360px]:text-[23px]"
        >
          <span className="text-[.68em] font-semibold tracking-normal text-map-soft">{place === null ? "Yet to race" : ordinal(place)}</span>
          <span className="group-hover:underline group-hover:decoration-2 group-hover:underline-offset-4">{fullName(driver)}</span>
        </Link>
        <p className="mt-1.5 text-[clamp(14px,.87vw,17px)] leading-tight font-semibold whitespace-nowrap max-[1351px]:text-[13px] max-[1001px]:mt-1 max-[1001px]:text-[15px] max-[760px]:text-[13px] max-[360px]:text-[12px]">
          {shortTeam(teamName(season, team))} · {count(points, "point")} · {count(wins, "win")}
        </p>
        <p className="mt-[5px] min-h-[2.6em] text-[clamp(13px,.83vw,16px)] leading-[1.3] font-medium text-balance text-map-soft max-[1351px]:text-[13px] max-[1001px]:mt-1 max-[1001px]:min-h-[1.3em] max-[1001px]:text-[14px] max-[760px]:mt-[3px] max-[760px]:min-h-[2.6em] max-[760px]:text-[13px] max-[360px]:text-[12px]">
          {factOf(season, driver.ref, race)}
        </p>
        <WayUnderDriver hand={hand} />
      </div>
    </section>
  );
}
