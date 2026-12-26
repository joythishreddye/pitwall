"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TryAgain } from "@/components/race/try-again";
import { getTeamHexColor } from "@/lib/constants/teams";
import { useChampionship } from "@/lib/hooks/use-championship";
import { seasonIn, standingsAddress } from "@/lib/standings/address";
import { Fold } from "./fold";
import { FullStandings } from "./list";
import { Star, type Hand } from "./star";
import { DriverCorner, Story } from "./words";

/** The Standings page: a season's championship round a car, race by race, then every driver and team in a list. */
export function StandingsPage() {
  const asked = useSearchParams();
  return <Standings year={seasonIn(asked.get("season"))} picked={asked.get("driver")} />;
}

/** The page before the address is read: everything in its place, and no season in it yet. */
export function StandingsWaiting() {
  return (
    <Fold season={null} hand={null}>
      <Star hand={null} />
      <Story headline={["", ""]}>{null}</Story>
      <Kept />
    </Fold>
  );
}

/** Under 1001px the driver shown and the names come below the car: their room is kept, so it stays put when they arrive. */
const Kept = () => <div aria-hidden="true" className="hidden max-[1001px]:order-5 max-[1001px]:block max-[1001px]:h-[340px] max-[760px]:h-[402px]" />;

/** Whoever a mouse and the keys are on for now, each on its own, in the season they're in. */
interface On {
  year: number;
  pointer: string | null;
  keys: string | null;
  /** Since when a mouse has gone from driver to driver while the keys were on a link about one, and when it last did */
  passing: { since: number; last: number } | null;
}

const NOBODY = { pointer: null, keys: null, passing: null };
/** A mouse that has gone from driver to driver for this long isn't only going by; one that rests this long starts over */
const PASSES_MS = 600;

/** One season, then the next in the same place: the links stay, so a keyboard keeps its focus on the one it pressed. */
function Standings({ year, picked }: { year: number; picked: string | null }) {
  const championship = useChampionship(year);
  const season = championship.state === "here" ? championship.season : null;

  // The race each season was left on: one gone back to comes back on it
  const [left, setLeft] = useState<Readonly<Record<number, number>>>({});
  const [on, setOn] = useState<On>({ year, ...NOBODY });
  // The driver just picked, or nobody, until the address has caught up
  const [asked, setAsked] = useState<{ ref: string | null } | null>(null);
  // A hand on another season isn't on this one, and isn't again when it comes back
  if (on.year !== year) {
    setOn({ year, ...NOBODY });
    setAsked(null);
  } else if (asked && asked.ref === picked) setAsked(null);

  const hand = useMemo((): Hand | null => {
    if (!season) return null;
    const race = Math.min(left[season.year] ?? Infinity, season.tables.length - 1);
    const { order } = season.tables[race];
    const find = (ref: string | null | undefined) => (ref ? order.find((s) => s.driver.ref === ref) : undefined);
    const chosen = find(asked ? asked.ref : picked)?.driver.ref ?? null;
    const keys = find(on.keys);
    const pick = (ref: string | null) => {
      window.history.replaceState(null, "", standingsAddress(season.year, ref));
      setAsked({ ref });
    };
    return {
      season,
      race,
      shown: find(on.pointer) ?? keys ?? find(chosen) ?? order[0],
      keys: keys?.driver.ref ?? null,
      chosen,
      look: (ref, by) => {
        const keysOn = ref !== null && by === "pointer" && document.activeElement?.matches("[data-his-name]:focus-visible");
        const at = performance.now();
        setOn((o) => {
          // The keys are on a link about him: a mouse going by doesn't put somebody else's there, and one that goes on from
          // driver to driver is a hand
          const goesOn = o.passing && (o.pointer || at - o.passing.last < PASSES_MS);
          const passing = keysOn ? { since: goesOn && o.passing ? o.passing.since : at, last: at } : null;
          if (passing && at - passing.since < PASSES_MS) return { ...o, passing };
          // The last to move has its say: the keys take over from a mouse that rests, and a mouse that leaves gives them back theirs
          const pointer = by === "pointer" ? ref : ref ? null : o.pointer;
          const now = by === "keys" ? ref : o.keys;
          return o.pointer === pointer && o.keys === now && o.passing === passing ? o : { ...o, pointer, keys: now, passing };
        });
      },
      choose: (ref) => {
        pick(ref);
        setOn((o) => ({ ...o, pointer: o.pointer && ref, keys: o.keys && ref }));
      },
      toRace: (to) => setLeft((l) => ({ ...l, [season.year]: to })),
      letGo: () => {
        if (chosen) pick(null);
        setOn((o) => ({ ...o, ...NOBODY }));
      },
      address: (ref) => standingsAddress(season.year, ref),
    };
  }, [season, left, on, asked, picked]);

  // The open season pressed again: nobody picked, and back at its end
  const [afresh, setAfresh] = useState(0);
  const again = () => {
    setOn({ year, ...NOBODY });
    setAsked({ ref: null });
    setAfresh((n) => n + 1);
  };
  const shown = hand?.shown;
  return (
    <div className="[--edge:clamp(16px,3vw,44px)] max-[760px]:[--edge:16px]" style={shown ? ({ "--paint": getTeamHexColor(shown.team) } as React.CSSProperties) : undefined}>
      <Fold season={year} hand={hand} onAgain={again}>
        <Star hand={hand} afresh={afresh} />
        {hand ? (
          <>
            <Story headline={hand.season.tables[hand.race].headline}>
              <p>{hand.season.tables[hand.race].line}</p>
            </Story>
            <DriverCorner hand={hand} />
          </>
        ) : championship.state === "failed" ? (
          <Story headline={["Couldn’t load", "the standings."]} more>
            <p>The championship data isn’t answering right now.</p>
            <TryAgain busy={championship.busy} onClick={championship.retry} />
          </Story>
        ) : championship.state === "none" ? (
          <Story headline={championship.headline} more>
            {championship.line ? <p>{championship.line}</p> : null}
            <Link href={standingsAddress(championship.instead)} className="inline-flex min-h-11 items-center font-semibold text-map-ink underline decoration-map-line underline-offset-4 hover:decoration-map-ink">
              See the {championship.instead} season
            </Link>
          </Story>
        ) : (
          <>
            <Story headline={["", ""]}>
              {/* Waits a moment before it says so, so a quick load never flashes it */}
              <p role="status" className="animate-map-wait">
                Loading the season…
              </p>
            </Story>
            <Kept />
          </>
        )}
      </Fold>
      {hand ? <FullStandings season={hand.season} chosen={hand.chosen} /> : null}
      {/* The season that came, or that didn't: the headline goes with the hand, and this stays */}
      <p role="status" className="sr-only">
        {season ? `${year}: ${season.tables[season.tables.length - 1].headline.join(" ")}` : championship.state === "failed" ? "Couldn’t load the standings." : championship.state === "none" ? championship.headline.join(" ") : ""}
      </p>
    </div>
  );
}
