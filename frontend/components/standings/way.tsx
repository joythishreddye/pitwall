import Link from "next/link";
import { compareAddress } from "@/lib/compare/address";
import { cn } from "@/lib/utils";
import { staysHis, type Hand } from "./star";

/**
 * The way to the Compare page, naming the two it opens on: the driver shown and the season's first, or its second for the
 * first himself. The one shown goes on the right of the scales, since the first driver picked there takes the left.
 */
function wayOf({ season, shown: { driver } }: Hand) {
  const [first, second] = season.drivers;
  const other = driver === first ? second : first;
  return other && { address: compareAddress(season.year, [other.ref, driver.ref]), words: `Compare ${driver.last} with ${other.last}` };
}

const Arrow = ({ strokeWidth, className }: { strokeWidth: number; className: string }) => (
  <svg viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true" className={className}>
    <path d="M3 15 15 3M5.5 3H15v9.5" />
  </svg>
);

/** Beside the way to the full standings, where the seasons leave room for the names. */
export function WayToCompare({ hand, className }: { hand: Hand; className: string }) {
  const way = wayOf(hand);
  return way ? (
    <Link href={way.address} prefetch={false} {...staysHis(hand)} className={cn("group", className, "max-[1280px]:hidden")}>
      <span className="group-hover:underline group-hover:underline-offset-4">{way.words}</span>
      <Arrow strokeWidth={1.9} className="size-[18px]" />
    </Link>
  ) : null;
}

/** On a smaller screen it's a line under the driver shown. */
export function WayUnderDriver({ hand }: { hand: Hand }) {
  const way = wayOf(hand);
  return way ? (
    <Link
      href={way.address}
      prefetch={false}
      {...staysHis(hand)}
      className="group mt-[5px] inline-flex min-h-11 items-center gap-2.5 font-display text-[18px] leading-none font-semibold tracking-[.004em] whitespace-nowrap hover:text-pw-red-text min-[1001px]:-mt-2 min-[1001px]:-mb-[13px] min-[1001px]:gap-2 min-[1001px]:text-[15px] min-[1280px]:hidden max-[760px]:text-[17px]"
    >
      <span className="underline decoration-[1.5px] underline-offset-[5px]">{way.words}</span>
      <Arrow strokeWidth={2.2} className="size-4 flex-none text-pw-red transition-transform duration-150 ease-[ease] motion-safe:group-hover:translate-x-[3px] motion-safe:group-hover:-translate-y-[3px]" />
    </Link>
  ) : null;
}
