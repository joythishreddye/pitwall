"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TryAgain } from "@/components/race/try-again";
import { getTeamHexColor } from "@/lib/constants/teams";
import { useChampionship } from "@/lib/hooks/use-championship";
import { ordinal } from "@/lib/race/story";
import { seasonIn, standingsAddress } from "@/lib/standings/address";
import { count } from "@/lib/standings/season";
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

/** Whoever the hand is on for now, in its season. */
interface Over {
  year: number;
  ref: string;
  by: "pointer" | "keys";
}

/** One season, then the next in the same place: the links stay, so a keyboard keeps its focus on the one it pressed. */
function Standings({ year, picked }: { year: number; picked: string | null }) {
  const championship = useChampionship(year);
  const season = championship.state === "here" ? championship.season : null;

  // The race each season was left on: one gone back to comes back on it
  const [left, setLeft] = useState<Readonly<Record<number, number>>>({});
  const [on, setOver] = useState<Over | null>(null);
  // A hand on another season isn't on this one
  const over = on?.year === year ? on : null;

  const hand = useMemo((): Hand | null => {
    if (!season) return null;
    const race = Math.min(left[season.year] ?? Infinity, season.tables.length - 1);
    const { order } = season.tables[race];
    const find = (ref: string | null | undefined) => (ref ? order.find((s) => s.driver.ref === ref) : undefined);
    const chosen = find(picked)?.driver.ref ?? null;
    const pick = (ref: string | null) => window.history.replaceState(null, "", standingsAddress(season.year, ref));
    return {
      season,
      race,
      shown: find(over?.ref) ?? find(chosen) ?? order[0],
      chosen,
      look: (ref, by) =>
        setOver((o) => {
          if (ref) return o?.year === season.year && o.ref === ref && o.by === by ? o : { year: season.year, ref, by };
          // A pointer that leaves doesn't take away what the keys are on
          return o?.by === by ? null : o;
        }),
      choose: (ref) => {
        pick(ref);
        setOver({ year: season.year, ref, by: "keys" });
      },
      toRace: (to) => setLeft((l) => ({ ...l, [season.year]: to })),
      letGo: () => {
        if (chosen) pick(null);
        setOver(null);
      },
      address: (ref) => standingsAddress(season.year, ref),
    };
  }, [season, left, over, picked]);

  const shown = hand?.shown;
  return (
    <div className="[--edge:clamp(16px,3vw,44px)] max-[760px]:[--edge:16px]" style={shown ? ({ "--paint": getTeamHexColor(shown.team) } as React.CSSProperties) : undefined}>
      <Fold season={year} hand={hand}>
        <Star hand={hand} />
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
      <p role="status" className="sr-only">
        {shown && over?.by === "keys" && left[year] !== undefined
          ? `After ${hand.season.races[hand.race].where}, ${shown.driver.last}: ${shown.place === null ? "yet to race" : `${ordinal(shown.place)}, ${count(shown.points, "point")}`}.`
          : ""}
      </p>
    </div>
  );
}
