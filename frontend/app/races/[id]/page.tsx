"use client";

import { use, useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { ApiError } from "@/lib/api-client";
import { gsap, useGSAP, respectsReducedMotion } from "@/lib/gsap";
import { raceStart } from "@/lib/hooks/use-countdown";
import { useRaceDetail, useRaceStrategy } from "@/lib/hooks/use-races";
import { isRaceId } from "@/lib/race-id";
import { getCircuitMeta, circuitPaths } from "@/lib/constants/circuits";
import { DrawPath } from "@/components/ui/draw-path";
import { ErrorState } from "@/components/error-state";
import { RaceResultsTable } from "@/components/races/RaceResultsTable";
import { PitStopsTable } from "@/components/races/PitStopsTable";
import { raceDay } from "@/lib/format";

type Tab = "results" | "pitstops";

/** `date` and `time` are the UTC start; `day` is the one shown, the day at the circuit (raceDay) */
function UpcomingRaceMessage({ date, time, day }: { date: string | null; time: string | null; day: string | null }) {
  // Upcoming until lights out, as on the homepage and /races: the start time is UTC (raceStart)
  const isFuture = date != null && raceStart(date, time) > new Date().getTime();
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
      <Clock className="h-8 w-8 text-f1-muted opacity-40" />
      <p className="text-f1-muted text-sm">
        {isFuture
          ? "This race hasn't taken place yet. Results will appear here after the chequered flag."
          : "Results for this race are not yet available."}
      </p>
      {isFuture && day && <p className="font-data text-sm text-f1-muted">{day}</p>}
    </div>
  );
}

export default function RaceDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const router = useRouter();
  const { id } = use(params);
  const raceId = Number(id);
  const [activeTab, setActiveTab] = useState<Tab>("results");
  const [drawComplete, setDrawComplete] = useState(false);

  const heroRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const skipRef = useRef(false);

  const { data: race, isLoading, error, refetch } = useRaceDetail(raceId);
  const { data: strategy, isError: strategyFailed, refetch: refetchStrategy } = useRaceStrategy(raceId);

  // Derive circuit data up here (before hooks) so useGSAP closures can reference it.
  // Safe when race is undefined (loading/error) — both will be null.
  const circuitMeta = race ? getCircuitMeta(race.circuit.name) : undefined;
  const circuitPath = circuitMeta ? circuitPaths[circuitMeta.key] : null;

  // On mount: hide content while the circuit draws. Skip for reduced motion.
  useGSAP(
    () => {
      if (!circuitPath || !contentRef.current || respectsReducedMotion()) return;
      gsap.set(contentRef.current, { opacity: 0, y: 20 });
    },
    { scope: pageRef }
  );

  // Reduced motion: collapse hero immediately and show content. It runs again once the race has loaded: on mount
  // the page is still loading, so there's no hero yet, and the drawing never reports it's done when motion is
  // reduced, so without this the hero would cover the race name and the top of the results for good.
  useGSAP(
    () => {
      if (!circuitPath || !respectsReducedMotion()) return;
      if (heroRef.current) gsap.set(heroRef.current, { height: 0 });
      if (contentRef.current) gsap.set(contentRef.current, { opacity: 1, y: 0 });
    },
    { scope: pageRef, dependencies: [circuitPath] }
  );

  // After draw: 500ms pause → hero collapses to 0 → content fades up.
  // Guarded by skipRef so it doesn't double-fire if user already scrolled.
  useGSAP(
    () => {
      if (!drawComplete || skipRef.current || !heroRef.current || !contentRef.current) return;

      gsap.timeline()
        .to(heroRef.current, {
          height: 0,
          duration: 0.6,
          delay: 0.5,
          ease: "pitwall-brake",
        })
        .to(
          contentRef.current,
          { opacity: 1, y: 0, duration: 0.4, ease: "pitwall-accel" },
          "-=0.15"
        );
    },
    { scope: pageRef, dependencies: [drawComplete] }
  );

  // Immediately collapse if user scrolls/wheels before draw completes.
  const triggerSkip = useCallback(() => {
    if (skipRef.current) return;
    skipRef.current = true;
    if (heroRef.current) {
      gsap.killTweensOf(heroRef.current.querySelectorAll("path"));
      gsap.to(heroRef.current, { height: 0, duration: 0.25, ease: "pitwall-brake" });
    }
    if (contentRef.current) {
      gsap.to(contentRef.current, { opacity: 1, y: 0, duration: 0.25, delay: 0.15, ease: "pitwall-accel" });
    }
  }, []);

  useEffect(() => {
    if (!circuitPath || respectsReducedMotion() || drawComplete) return;
    window.addEventListener("wheel", triggerSkip, { once: true, passive: true });
    window.addEventListener("touchstart", triggerSkip, { once: true, passive: true });
    return () => {
      window.removeEventListener("wheel", triggerSkip);
      window.removeEventListener("touchstart", triggerSkip);
    };
  }, [circuitPath, drawComplete, triggerSkip]);

  const handleDrawComplete = useCallback(() => {
    setDrawComplete(true);
  }, []);

  if (isLoading) {
    return (
      <div className="relative">
        <div className="h-screen flex items-center justify-center bg-f1-dark">
          <div className="w-72 h-72 bg-f1-grid/10 animate-pulse" />
        </div>
        <div className="px-4 pb-8 pt-6 md:px-8">
          <div className="h-8 w-80 bg-f1-grid/30 rounded-sm animate-pulse mb-2" />
          <div className="h-4 w-60 bg-f1-grid/30 rounded-sm animate-pulse" />
        </div>
      </div>
    );
  }

  // No race to show. An id that can't name a race (no request is made) or a 404 means the race doesn't exist; anything
  // else (a server error, a dropped connection or none at all, the client's timeout) is a failed
  // load the reader can retry. Retry also reloads the pit stops whenever there are none yet (failed, or failing but not
  // rendered so yet), since nothing else would. A background refetch that fails keeps the race already on screen.
  if (!race) {
    const missing = !isRaceId(raceId) || (error instanceof ApiError && error.status === 404);
    const retry = () => {
      void refetch();
      if (!strategy) void refetchStrategy();
    };
    return (
      <div className="p-4 md:p-8">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-1.5 text-f1-muted text-sm hover:text-f1-text transition-colors duration-150 mb-6 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Races
        </button>
        {missing ? (
          <p className="text-f1-muted">Race not found.</p>
        ) : (
          <ErrorState message="Couldn't load this race." onRetry={retry} />
        )}
      </div>
    );
  }

  const winnerMs = race.results[0]?.time_millis ?? null;

  return (
    <div ref={pageRef} className="relative">
      {/* Hero circuit — absolute overlay so content sits at y=0 always.
          Collapses to height 0 after draw; content is already in position. */}
      {circuitPath && (
        <div
          ref={heroRef}
          className="absolute inset-x-0 top-0 h-[calc(100dvh-var(--pw-header-h))] flex items-center justify-center px-8 overflow-hidden bg-f1-dark z-20"
        >
          <DrawPath
            d={circuitPath.d}
            viewBox={circuitPath.viewBox}
            color="var(--color-f1-cyan)"
            strokeWidth={2}
            outlined
            duration={3.5}
            trigger="mount"
            onComplete={handleDrawComplete}
            className="w-full h-full max-w-4xl max-h-full opacity-[0.28]"
          />
        </div>
      )}

      {/* Content section — fades in after hero collapses */}
      <div ref={contentRef} className="px-4 pb-8 md:px-8">
        <button
          onClick={() => router.back()}
          className="inline-flex items-center gap-1.5 text-f1-muted text-sm hover:text-f1-text transition-colors duration-150 mt-6 mb-2 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Races
        </button>

        {/* Flex row: left col (flex-1) = title + meta strip stacked.
            Right col = circuit. items-stretch gives circuit definite height
            = left col height; aspect-ratio:1 resolves width from that height.
            No gap hacks, no mt-auto, no grid circular dependency. */}
        <div className="mb-6 pt-6 border-t border-f1-grid flex items-stretch gap-8">

          {/* Left: title row + meta strip, stacked with gap-4 */}
          <div className="flex-1 min-w-0 flex flex-col gap-4">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">{race.name}</h1>
              {/* Each "|" belongs to the piece after it, and the row is pulled left by one gap inside a clipped box,
                  so a piece that starts a line has its "|" cut off: a wrapped line never starts or ends with one */}
              <div className="mt-1 overflow-hidden">
                <div className="-ml-7 flex flex-wrap gap-y-1 text-sm text-f1-muted">
                  <span className="relative pl-7">
                    <span className="absolute left-3 text-f1-grid" aria-hidden="true">|</span>
                    <span>{race.circuit.name}</span>
                  </span>
                  <span className="relative pl-7">
                    <span className="absolute left-3 text-f1-grid" aria-hidden="true">|</span>
                    <span className="font-data">{raceDay(race)}</span>
                  </span>
                  <span className="relative pl-7">
                    <span className="absolute left-3 text-f1-grid" aria-hidden="true">|</span>
                    <span>Round {race.round}</span>
                  </span>
                </div>
              </div>
            </div>

            {circuitMeta && (
              <div className="flex items-center gap-6 px-4 py-3 border border-f1-grid bg-f1-dark-2 rounded-sm text-sm flex-wrap">
                <div>
                  <span className="text-[11px] text-f1-muted uppercase tracking-wider block">Length</span>
                  <p className="font-data font-semibold">{circuitMeta.lengthKm} km</p>
                </div>
                <div>
                  <span className="text-[11px] text-f1-muted uppercase tracking-wider block">Turns</span>
                  <p className="font-data font-semibold">{circuitMeta.turns}</p>
                </div>
                {/* DRS ran from 2011 to 2025; the 2026 cars have none */}
                {race.season >= 2011 && race.season <= 2025 && (
                  <div>
                    <span className="text-[11px] text-f1-muted uppercase tracking-wider block">DRS Zones</span>
                    <p className="font-data font-semibold">{circuitMeta.drsZones}</p>
                  </div>
                )}
                {circuitMeta.lapRecord && (
                  <div>
                    <span className="text-[11px] text-f1-muted uppercase tracking-wider block">Lap Record</span>
                    <p className="font-data font-semibold">
                      {circuitMeta.lapRecord.time}
                      <span className="text-f1-muted font-normal ml-1.5">
                        {circuitMeta.lapRecord.driver} ({circuitMeta.lapRecord.year})
                      </span>
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right: circuit thumbnail — visible once content fades in */}
          {circuitPath && (
            <div
              className="shrink-0 w-36 h-36"
              style={{ aspectRatio: '1 / 1' }}
              aria-hidden="true"
            >
              <svg viewBox={circuitPath.viewBox} className="w-full h-full">
                <path
                  d={circuitPath.d}
                  fill="none"
                  stroke="var(--color-f1-cyan)"
                  strokeWidth={8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.65}
                />
              </svg>
            </div>
          )}
        </div>

        {/* Tabs */}
        <div role="tablist" className="flex gap-0 mb-6 border-b border-f1-grid">
          {(["results", "pitstops"] as const).map((tab) => (
            <button
              key={tab}
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "px-4 py-2 text-sm font-medium capitalize transition-colors duration-150 cursor-pointer",
                activeTab === tab
                  ? "text-f1-text border-b-2 border-f1-red"
                  : "text-f1-muted hover:text-f1-text"
              )}
            >
              {tab === "pitstops" ? "Pit Stops" : "Results"}
            </button>
          ))}
        </div>

        {activeTab === "results" ? (
          race.results.length === 0 ? (
            <UpcomingRaceMessage date={race.date} time={race.time} day={raceDay(race)} />
          ) : (
            <RaceResultsTable results={race.results} winnerMs={winnerMs} />
          )
        ) : strategy ? (
          <PitStopsTable strategy={strategy} season={race.season} finished={race.results.length > 0} />
        ) : strategyFailed ? (
          <ErrorState message="Couldn't load the pit stops." onRetry={() => void refetchStrategy()} />
        ) : (
          // still loading (or reloading after a Retry): the table would say the race has no pit stop data
          <div role="status" aria-label="Loading pit stops" className="flex flex-col gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 bg-f1-grid/30 animate-pulse" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
