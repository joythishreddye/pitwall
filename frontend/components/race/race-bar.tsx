import { ArrowDown } from "lucide-react";
import { formatDay } from "@/lib/race/day";
import type { CircuitPath } from "@/lib/constants/circuits";
import { raceDay } from "@/lib/format";
import type { RaceInBrief } from "@/lib/schemas/races";
import { cn } from "@/lib/utils";
import { CircuitMark } from "./circuit-mark";

/** Which race it is: its circuit's outline, its name, where and when, and the way down to the full result. */
export function RaceBar({ race, circuit, result }: { race: RaceInBrief; circuit: CircuitPath | null; result: boolean }) {
  const where = race.circuit.location ?? race.circuit.name;
  return (
    <div className="flex min-w-0 items-center justify-between gap-[18px] max-[760px]:gap-2">
      <div className="flex min-w-0 items-center gap-4 max-[760px]:gap-2.5 max-[370px]:gap-[7px]">
        {circuit ? (
          <CircuitMark
            circuit={circuit}
            lands={race.id}
            className="h-12 w-[77px] flex-none overflow-visible max-[760px]:h-[35px] max-[760px]:w-[55px] max-[370px]:h-8 max-[370px]:w-[43px]"
          />
        ) : null}
        <div className="min-w-0">
          <p
            id="race-name"
            className={cn(
              "truncate font-display text-[24px] leading-[1.05] font-semibold tracking-[-.012em]",
              // "Barcelona-Catalunya Grand Prix" takes a size less to fit a phone whole
              race.name.length > 26
                ? "max-[760px]:text-[18px] max-[370px]:text-[17px]"
                : "max-[760px]:text-[21px] max-[370px]:text-[19px]",
            )}
          >
            {race.name}
          </p>
          <p className="truncate text-[15px] leading-[1.48] font-medium text-map-soft max-[760px]:text-[13px] max-[760px]:leading-normal max-[370px]:text-[12px]">
            {where} · {formatDay(raceDay(race), true)}
          </p>
        </div>
      </div>
      {result ? (
        <a href="#result" className={JUMP}>
          <span className="group-hover:underline group-hover:underline-offset-4">Full result</span>
          <ArrowDown className={JUMP_ICON} strokeWidth={1.9} aria-hidden="true" />
        </a>
      ) : null}
    </div>
  );
}

export const JUMP =
  "group inline-flex min-h-11 flex-none items-center justify-center gap-[11px] text-[16px] leading-[1.2] font-semibold whitespace-nowrap max-[760px]:gap-1.5 max-[760px]:text-[14px] max-[370px]:gap-1 max-[370px]:text-[13px]";
export const JUMP_ICON = "size-[23px] max-[760px]:size-[18px] max-[370px]:size-4";
