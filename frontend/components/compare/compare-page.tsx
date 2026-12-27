"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TryAgain } from "@/components/race/try-again";
import { compareAddress, pairIn, type Pair } from "@/lib/compare/address";
import type { View } from "@/lib/compare/scales";
import { racersOf, verdictOf, type Two } from "@/lib/compare/words";
import { useChampionship } from "@/lib/hooks/use-championship";
import { seasonIn } from "@/lib/standings/address";
import { Bar } from "./bar";
import { Board, type Weighing } from "./board";
import { HandWords, NoWords, Verdict, WayOut } from "./words";

/** The Compare page: any two drivers of a season on a balance, and the season run back between them. */
export function ComparePage() {
  const asked = useSearchParams();
  return <Compare year={seasonIn(asked.get("season"))} drivers={asked.get("drivers")} />;
}

/** The page before the address is read: the scales draw themselves meanwhile. */
export function CompareWaiting() {
  return (
    <Frame season={null} pair={null} board={<Board weighing={null} waiting onView={() => {}} />}>
      <Verdict headline="">{null}</Verdict>
      <NoWords />
    </Frame>
  );
}

function Frame({ season, pair, board, children }: { season: number | null; pair: Pair | null; board: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[calc(100svh-70px)] flex-col [--edge:clamp(16px,3vw,44px)] max-[1181px]:min-h-0">
      <Bar season={season} pair={pair} />
      {board}
      <div className="flex items-start justify-between gap-10 px-(--edge) pt-3 pb-[26px] max-[1181px]:flex-col max-[1181px]:items-stretch max-[1181px]:gap-1.5 max-[1181px]:pt-1">{children}</div>
    </div>
  );
}

/** Nobody's hand on the scales: the two of them at the end of what's been run. */
const atRest = (on: Two, run: number): View => ({ on, next: 0, named: false, first: null, who: null, race: null, weighed: run });

function Compare({ year, drivers }: { year: number; drivers: string | null }) {
  const championship = useChampionship(year);
  const season = championship.state === "here" ? championship.season : null;
  const racers = useMemo(() => (season ? racersOf(season) : null), [season]);
  const asked = useMemo(() => pairIn(drivers), [drivers]);
  // The two in the address if they both raced that season, else its first two
  const found = racers && asked ? asked.map((ref) => racers.findIndex((r) => r.driver.ref === ref)) : null;
  const there = found !== null && found.every((i) => i >= 0);
  const [left, right] = there ? found : [0, 1];

  const [seen, setSeen] = useState<{ year: number; view: View } | null>(null);
  const weighing = useMemo((): Weighing | null => {
    if (!season || !racers) return null;
    const on: Two = [left, right];
    // A season read again may have fewer drivers or races than what was last seen of it
    const known =
      seen?.year === year &&
      Math.max(...seen.view.on, seen.view.who ?? 0, seen.view.first ?? 0) < racers.length &&
      Math.max(seen.view.weighed, seen.view.race ?? 0) <= season.tables.length;
    return {
      season,
      racers,
      on,
      view: known ? seen.view : atRest(on, 0),
      pairOf: ([x, y]) => [racers[x].driver.ref, racers[y].driver.ref],
    };
  }, [season, racers, left, right, seen, year]);

  // An address with somebody who isn't in the season names nobody, rather than the wrong two
  const wrong = season !== null && drivers !== null && !there;
  useEffect(() => {
    if (wrong) window.history.replaceState(null, "", compareAddress(year));
  }, [wrong, year]);

  const onView = (view: View) => {
    if (!weighing) return;
    setSeen({ year, view });
    if (view.on[0] !== left || view.on[1] !== right) window.history.replaceState(null, "", compareAddress(year, weighing.pairOf(view.on)));
  };

  const verdict = weighing ? verdictOf(weighing.season, weighing.racers[weighing.view.on[0]], weighing.racers[weighing.view.on[1]]) : null;
  const pair = weighing ? weighing.pairOf(weighing.view.on) : asked;
  const title = `${weighing ? `${weighing.view.on.map((i) => weighing.racers[i].driver.last).join(" and ")}, ${year}` : "Compare"} · PitWall`;
  useEffect(() => {
    document.title = title;
  }, [title]);

  return (
    <Frame season={year} pair={pair} board={<Board weighing={weighing} waiting={championship.state === "loading"} onView={onView} />}>
      {weighing && verdict ? (
        <Verdict headline={verdict.headline}>
          <p>{verdict.line}</p>
        </Verdict>
      ) : championship.state === "failed" ? (
        <>
          <Verdict headline="Couldn’t load the season.">
            <p>The championship data isn’t answering right now.</p>
          </Verdict>
          <WayOut>
            <TryAgain busy={championship.busy} onClick={championship.retry} />
          </WayOut>
        </>
      ) : championship.state === "none" ? (
        <>
          <Verdict headline={championship.headline.join(" ")}>{championship.line ? <p>{championship.line}</p> : null}</Verdict>
          <WayOut>
            <Link
              href={compareAddress(championship.instead, asked)}
              className="inline-flex min-h-11 items-center text-[16px] font-semibold underline decoration-map-line underline-offset-4 hover:decoration-map-ink"
            >
              See the {championship.instead} season
            </Link>
          </WayOut>
        </>
      ) : (
        <>
          <Verdict headline="">
            {/* Waits a moment before it says so, so a quick load never flashes it */}
            <p role="status" className="animate-map-wait">
              Loading the season…
            </p>
          </Verdict>
          <NoWords />
        </>
      )}
      {weighing ? <HandWords weighing={weighing} /> : null}
      {/* A pick made with the keys leaves them where they were, so the verdict on the new two says itself */}
      <p role="status" className="sr-only">
        {verdict ? `${year}: ${verdict.headline}` : championship.state === "failed" ? "Couldn’t load the season." : championship.state === "none" ? championship.headline.join(" ") : ""}
      </p>
    </Frame>
  );
}
