import { useMemo } from "react";
import { formatPoints } from "@/lib/format";
import { count, fullName } from "@/lib/standings/season";
import { cn } from "@/lib/utils";
import type { Hand } from "./star";

/** A season's races before it's known, so the scale keeps its place */
const BARE = Array.from({ length: 24 }, () => null);
const NOTHING = "·";

/** The season on a scale: a notch a race with what it gave the driver shown, and a marker the hand pulls. */
export function Scale({ hand, step }: { hand: Hand | null; step: (by: number) => void }) {
  const races = hand?.season.races ?? BARE;
  const run = hand?.season.tables.length ?? 0;
  const at = hand?.race ?? 0;
  const race = hand?.season.races[at];
  // Null for one who wasn't in that weekend, which isn't the same as one who scored nothing
  const took = hand?.shown.driver.weekends[at]?.points ?? null;
  const inset = { left: `calc(50% / ${races.length})`, right: `calc(50% / ${races.length})` };
  return (
    <div className="relative col-span-full row-start-2 grid min-w-0 grid-cols-[var(--rail)_minmax(0,1fr)_var(--rail)] items-center max-[1001px]:order-4 max-[1001px]:row-start-auto max-[1001px]:grid-cols-2 max-[1001px]:grid-rows-[31px_45px] max-[760px]:grid-rows-[28px_44px]">
      <div className={cn("flex min-w-0 flex-col gap-[5px]", !run && "invisible")}>
        <strong className="flex items-center gap-2 font-display text-[clamp(18px,1.1vw,22px)] leading-none font-semibold whitespace-nowrap max-[1351px]:gap-[5px] max-[1351px]:text-[17px] max-[1001px]:gap-2 max-[1001px]:text-[19px] max-[760px]:gap-[5px] max-[760px]:text-[17px] max-[360px]:text-[15px]">
          <svg viewBox="0 0 34 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="h-4 w-[31px] flex-none max-[1351px]:w-[25px] max-[1001px]:w-[31px] max-[760px]:w-6 max-[360px]:w-[19px]">
            <path d="M1 8H33M8 1L1 8 8 15M26 1L33 8 26 15" />
          </svg>
          Drag to rewind
        </strong>
        <small className="text-[14px] leading-[1.1] font-medium text-map-soft max-[1351px]:text-[13px] max-[1001px]:hidden">Points each weekend</small>
      </div>
      <div
        data-s="scale"
        {...(hand && race
          ? {
              role: "slider",
              tabIndex: 0,
              "aria-label": "Race weekend",
              "aria-valuemin": 1,
              "aria-valuemax": run,
              "aria-valuenow": at + 1,
              "aria-valuetext": `Race ${at + 1} of ${races.length}, ${race.name}, ${race.day}. ${fullName(hand.shown.driver)} ${took === null ? "didn’t race" : `took ${count(took, "point")}`} that weekend.`,
              "aria-describedby": "star-keys",
            }
          : {})}
        className={cn(
          "relative h-[68px] min-w-0 touch-pan-y touch-pinch-zoom [-webkit-tap-highlight-color:transparent] max-[1001px]:order-3 max-[1001px]:col-span-2 max-[1001px]:h-[45px] max-[760px]:h-11 low:h-16",
          hand && "cursor-ew-resize",
        )}
      >
        <div className="pointer-events-none absolute inset-y-0" style={inset}>
          <i className="absolute inset-x-0 top-[26px] h-px bg-map-soft/55 max-[1001px]:top-[17px] max-[760px]:top-[23px]" />
          <i data-s="travel" hidden={!run} className="absolute top-[26px] left-0 h-[1.5px] w-full origin-left bg-map-ink max-[1001px]:top-[17px] max-[760px]:top-[23px]" />
        </div>
        <Notches hand={hand} />
        <div className="pointer-events-none absolute inset-y-0" style={inset}>
          <div data-s="needle" className={cn("absolute inset-0 will-change-transform", !run && "invisible")}>
            <i className="absolute top-1 -left-[7px] size-3.5 bg-map-ink [clip-path:polygon(0_0,100%_0,50%_100%)] max-[1001px]:top-0 max-[1001px]:-left-1.5 max-[1001px]:h-[9px] max-[1001px]:w-3 max-[760px]:top-[3px] max-[760px]:h-2.5" />
            <b className="absolute top-[17px] -left-[9px] size-[19px] rounded-full border-[1.5px] border-map-ink max-[1001px]:top-2 max-[760px]:top-[15px] max-[760px]:-left-2 max-[760px]:size-[17px]" />
          </div>
        </div>
      </div>
      <div className={cn("flex min-w-0 items-center justify-between pl-px max-[1001px]:order-2 max-[1001px]:justify-end max-[1001px]:p-0", !race && "invisible")}>
        <Step way="Previous" off={at <= 0} onClick={() => step(-1)} />
        <div className="flex min-w-0 flex-1 flex-col items-center gap-[5px] text-center max-[1001px]:flex-none max-[1001px]:flex-row max-[1001px]:gap-2 max-[760px]:gap-[5px]">
          <strong
            className={cn(
              "font-display text-[clamp(17px,1.05vw,21px)] leading-none font-semibold whitespace-nowrap max-[1001px]:text-[19px] max-[760px]:text-[17px] max-[360px]:text-[15px]",
              // The narrow rail of a laptop has room for "Monte Carlo" and not for "Mexico City GP"
              (race?.city.length ?? 0) > 13 && "min-[1001px]:max-[1500px]:text-[15px]",
            )}
          >
            {race?.city}
          </strong>
          <small className="text-[13px] leading-[1.1] font-medium whitespace-nowrap text-map-soft max-[1001px]:text-[14px] max-[760px]:text-[12px]">
            {race?.day}
            <span className="max-[1001px]:hidden">
              {" "}
              · {at + 1} / {races.length}
            </span>
            {took === null ? null : <span className="min-[1001px]:hidden"> · {formatPoints(took)} pts</span>}
          </small>
        </div>
        <Step way="Next" off={at >= run - 1} onClick={() => step(1)} />
      </div>
    </div>
  );
}

/** A race each: a diamond in his colour for one he won, bare for one still to come. */
function Notches({ hand }: { hand: Hand | null }) {
  const races = hand?.season.races ?? BARE;
  const driver = hand?.shown.driver;
  const at = hand?.race ?? 0;
  return useMemo(
    () => (
      <div className="pointer-events-none absolute inset-0 flex" aria-hidden="true">
        {races.map((_, k) => {
          const weekend = driver?.weekends[k];
          const later = !weekend || k > at;
          return (
            <span key={k} className="group relative flex min-w-0 flex-1 justify-center">
              <i className="absolute top-6 left-0 h-[5px] w-px bg-map-soft/55 group-first:hidden max-[1001px]:top-[15px] max-[760px]:top-[21px]" />
              {weekend?.won ? (
                <i
                  className={cn(
                    "absolute top-[22px] size-[9px] rotate-45 border-[1.4px] max-[1001px]:top-[13px] max-[760px]:top-5 max-[760px]:size-[7px]",
                    later ? "border-map-soft/60 bg-map-chalk" : "border-map-ink bg-(--paint)",
                  )}
                />
              ) : (
                <i className={cn("absolute top-[21px] h-[11px] w-px max-[1001px]:top-3 max-[760px]:top-4 max-[760px]:h-[15px]", later ? "bg-map-line" : "bg-map-ink")} />
              )}
              <span
                className={cn(
                  "absolute top-10 text-[clamp(13px,.83vw,16px)] leading-none tabular-nums max-[1001px]:top-[30px] max-[1001px]:text-[13px] max-[760px]:hidden",
                  weekend?.won || k === at ? "font-semibold text-map-ink" : "font-medium text-map-soft",
                  weekend?.points != null && k === at && "underline underline-offset-4",
                )}
              >
                {weekend ? (weekend.points === null ? NOTHING : formatPoints(weekend.points)) : null}
              </span>
            </span>
          );
        })}
      </div>
    ),
    [races, driver, at],
  );
}

function Step({ way, off, onClick }: { way: "Previous" | "Next"; off: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`${way} race`}
      aria-disabled={off}
      onClick={off ? undefined : onClick}
      className={cn(
        "group grid size-11 flex-none place-items-center max-[1001px]:hidden",
        way === "Next" ? "-mr-2 max-[1351px]:-mr-[13px]" : "-ml-2 max-[1351px]:-ml-[13px]",
        off ? "cursor-default text-map-soft/60" : "cursor-pointer",
      )}
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true" className={cn("size-[18px] stroke-[1.7]", !off && "group-hover:stroke-[2.6]")}>
        <path d={way === "Next" ? "M7 3L14 10 7 17" : "M13 3L6 10 13 17"} />
      </svg>
    </button>
  );
}
