"use client";

import { useState } from "react";
import { CURRENT_SEASON } from "@/lib/constants/season";
import { useStandings } from "@/lib/hooks/use-standings";
import { DriverGrid } from "@/components/drivers";
import { ErrorState } from "@/components/error-state";
import { SeasonSelector } from "@/components/season-selector";

export default function DriversPage() {
  const [season, setSeason] = useState(CURRENT_SEASON);
  const { data, error, refetch } = useStandings(season, "driver");
  const drivers = data?.driver_standings ?? [];

  return (
    <div className="p-8">
      <div className="mb-6">
        <div className="flex items-center gap-4 mb-1">
          <h1 className="font-heading text-2xl font-bold tracking-tight">Drivers</h1>
          <SeasonSelector value={season} onChange={setSeason} />
        </div>
        <p className="text-f1-muted text-xs font-mono uppercase tracking-widest">
          {drivers.length > 0 ? `${drivers.length} DRIVERS // ${season} CHAMPIONSHIP` : ""}
        </p>
      </div>

      {/* The drivers once they're in, even when a later refresh fails (offline, an older season picked again keeps its
          list); the error only when there's nothing to show; else the placeholder while they load */}
      {data ? (
        <DriverGrid drivers={drivers} />
      ) : error ? (
        <ErrorState message="Failed to load drivers" onRetry={refetch} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-w-5xl">
          {Array.from({ length: 9 }, (_, i) => (
            <div
              key={i}
              className="border border-f1-grid bg-f1-dark-2 rounded-sm h-28 animate-pulse"
            />
          ))}
        </div>
      )}
    </div>
  );
}
