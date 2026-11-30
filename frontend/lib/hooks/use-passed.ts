"use client";

import { useCallback, useSyncExternalStore } from "react";

// How often the page looks at the clock while the instant is still ahead
const CHECK_MS = 1000;

/** Whether `instant` (an ISO date-time) is at or before `now`; false for none or one that can't be read. */
export function hasPassed(instant: string | null, now: number): boolean {
  const at = instant ? Date.parse(instant) : Number.NaN;
  return !Number.isNaN(at) && now >= at;
}

/**
 * Whether `instant` has passed on this device's clock. It's read on every render, so a page that starts from an
 * instant already past (a briefing kept from before, or one that arrives late) shows it from its first paint. While
 * the instant is ahead the clock is checked every second, and again when the tab is shown, since a hidden tab's
 * timers are slowed.
 */
export function usePassed(instant: string | null): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!instant || Number.isNaN(Date.parse(instant)) || hasPassed(instant, Date.now())) return () => {};
      const check = () => {
        notify();
        if (hasPassed(instant, Date.now())) stop();
      };
      const every = setInterval(check, CHECK_MS);
      document.addEventListener("visibilitychange", check);
      function stop() {
        clearInterval(every);
        document.removeEventListener("visibilitychange", check);
      }
      return stop;
    },
    [instant],
  );
  // The server renders no briefing, so it has nothing that could have passed
  return useSyncExternalStore(subscribe, () => hasPassed(instant, Date.now()), () => false);
}
