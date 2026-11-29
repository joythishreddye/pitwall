"use client";

import { useSeasons } from "@/lib/hooks/use-races";

export function SeasonSelector({
  value,
  onChange,
}: {
  value: number;
  onChange: (year: number) => void;
}) {
  const { data: seasons, isError, refetch } = useSeasons();
  // A list that failed to load offers only the season shown, so opening the picker tries the list again: on focus,
  // and on a tap or click of a picker already focused (closing it keeps the focus, so a second failure would need
  // focus to move away first). Only with no list at all: a failed refresh keeps the list it had. A call still in
  // flight is reused, not restarted, since a click fires both events.
  const retryList = () => {
    if (isError && !seasons) void refetch({ cancelRefetch: false });
  };

  return (
    <select
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      onFocus={retryList}
      onPointerDown={retryList}
      aria-label="Select season"
      className="bg-f1-dark-2 border border-f1-grid text-f1-text text-sm font-mono px-3 py-1.5 rounded-sm cursor-pointer hover:border-f1-muted/50 transition-colors duration-150"
    >
      {seasons
        ? seasons.map((s) => (
            <option key={s.year} value={s.year}>
              {s.year} ({s.race_count} races)
            </option>
          ))
        : <option value={value}>{value}</option>
      }
    </select>
  );
}
