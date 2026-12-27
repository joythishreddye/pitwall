import { useLayoutEffect, useRef } from "react";
import { getTeamHexColor } from "@/lib/constants/teams";
import { formatPoints } from "@/lib/format";
import { leftOf } from "@/lib/standings/air";
import { ordinal } from "@/lib/race/story";
import { count, fullName, type Standing } from "@/lib/standings/season";
import { cn } from "@/lib/utils";
import type { Hand } from "./star";

/** Everyone in the order of the table: half down each side of the car, or in rows under it where there's no room. */
export function Names({ hand }: { hand: Hand }) {
  const { order } = hand.season.tables[hand.race];
  const { keys } = hand;
  const half = leftOf(order.length);
  const box = useRef<HTMLDivElement>(null);
  // The names stay in their places and the drivers go through them, so the focus follows the one the keys are on
  useLayoutEffect(() => {
    const on = document.activeElement;
    const slot = order.findIndex((s) => s.driver.ref === keys);
    if (slot < 0 || !(on instanceof HTMLElement) || !box.current?.contains(on) || on.dataset.slot === String(slot)) return;
    box.current.querySelector<HTMLElement>(`[data-slot="${slot}"]`)?.focus({ preventScroll: true });
  }, [order, keys]);
  const names = order.map((standing, slot) => <Name key={slot} slot={slot} standing={standing} right={slot >= half} hand={hand} />);
  return (
    <div
      ref={box}
      role="group"
      aria-label="Drivers in championship order"
      onPointerLeave={(e) => e.pointerType !== "touch" && hand.look(null, "pointer")}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) hand.look(null, "keys");
      }}
      className="contents max-[1001px]:order-6 max-[1001px]:grid max-[1001px]:grid-cols-7 max-[1001px]:content-start max-[1001px]:pb-4 max-[760px]:grid-cols-5 max-[760px]:pb-2"
    >
      <div className="col-start-1 row-start-1 flex min-h-0 min-w-0 flex-col max-[1001px]:contents">{names.slice(0, half)}</div>
      <div className="col-start-3 row-start-1 flex min-h-0 min-w-0 flex-col max-[1001px]:contents">{names.slice(half)}</div>
    </div>
  );
}

function Name({ slot, standing, right, hand }: { slot: number; standing: Standing; right: boolean; hand: Hand }) {
  const { driver, place, points, wins } = standing;
  const shown = standing === hand.shown;
  const waiting = place === null;
  return (
    <a
      href={hand.address(driver.ref)}
      data-slot={slot}
      data-driver={driver.ref}
      draggable={false}
      // The names are one stop for Tab, at the one the keys are on or the driver shown; the arrow keys go through them
      tabIndex={(hand.keys ? driver.ref === hand.keys : shown) ? 0 : -1}
      aria-current={hand.chosen === driver.ref ? "true" : undefined}
      aria-label={`${waiting ? "Yet to race" : ordinal(place)}, ${fullName(driver)}, ${count(points, "point")}, ${count(wins, "win")}`}
      onPointerEnter={(e) => e.pointerType !== "touch" && !e.buttons && hand.look(driver.ref, "pointer")}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) hand.look(driver.ref, "keys");
        else if (hand.keys !== driver.ref) hand.look(null, "keys");
      }}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        hand.choose(driver.ref);
      }}
      data-ring-inside=""
      className="group flex min-h-0 min-w-0 flex-1 basis-0 items-center [-webkit-tap-highlight-color:transparent] max-[1001px]:h-11 max-[1001px]:flex-none"
    >
      <span
        style={shown ? ({ "--paint": getTeamHexColor(standing.team) } as React.CSSProperties) : undefined}
        className={cn(
          "slant relative -mx-0.5 grid h-[34px] w-[calc(100%+4px)] min-w-0 grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-[clamp(4px,.47vw,9px)] [--slant:6px] low:h-7",
          "max-[1351px]:grid-cols-[18px_minmax(0,1fr)_auto] max-[1351px]:gap-[5px]",
          "max-[1001px]:mx-0.5 max-[1001px]:h-9 max-[1001px]:w-[calc(100%-4px)] max-[1001px]:grid-cols-[20px_auto] max-[1001px]:justify-center max-[1001px]:px-[5px]",
          "max-[760px]:mx-px max-[760px]:w-[calc(100%-2px)] max-[760px]:grid-cols-[15px_auto] max-[760px]:gap-1 max-[760px]:px-px max-[360px]:grid-cols-[14px_auto] max-[360px]:gap-0.5",
          right ? "pr-1.5 pl-3.5 max-[1351px]:pl-[9px]" : "pr-3 pl-1.5 max-[1351px]:pr-2",
          shown
            ? "bg-map-ink text-white before:absolute before:inset-y-0 before:left-[3px] before:w-[5px] before:-skew-x-[10deg] before:bg-(--paint) max-[1001px]:before:left-1 max-[760px]:before:left-[3px] max-[760px]:before:w-1"
            : "group-hover:bg-map-ink/9",
        )}
      >
        <span
          className={cn(
            "text-[14px] leading-none font-medium tabular-nums max-[1351px]:text-[13px] max-[760px]:text-[12px]",
            shown ? "pl-[5px] max-[1001px]:pl-0" : "text-map-soft",
          )}
        >
          {waiting ? "—" : String(place).padStart(2, "0")}
        </span>
        <span
          className={cn(
            "font-display text-[clamp(18px,1.18vw,23px)] leading-none tracking-[-.012em] whitespace-nowrap max-[1351px]:text-[17px] low:text-[18px] max-[1001px]:hidden",
            shown ? "font-extrabold" : "font-semibold",
            waiting && !shown && "text-map-soft",
          )}
        >
          {driver.last}
        </span>
        <span
          className={cn(
            "hidden font-display text-[20px] leading-none font-semibold max-[1001px]:block max-[760px]:text-[19px] max-[360px]:text-[17px]",
            waiting && !shown && "text-map-soft",
          )}
        >
          {driver.code}
        </span>
        <span
          className={cn(
            "text-[clamp(14px,.88vw,17px)] leading-none font-semibold tabular-nums max-[1351px]:text-[13px] low:text-[14px] max-[1001px]:hidden",
            shown ? "" : "text-map-soft",
          )}
        >
          {formatPoints(points)}
        </span>
      </span>
    </a>
  );
}
