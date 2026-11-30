"use client";

import { useEffect, useState } from "react";

// How often the page reads its clock against the instant. One timer set for the whole wait could fire late, since
// it may not count while the computer sleeps; a short check reads the wall clock afresh each time.
const CHECK_MS = 1000;

/** Whether `instant` (an ISO time) has come by `now`. Never for no instant or an unreadable one. */
export function hasPassed(instant: string | null, now: number): boolean {
  const at = instant ? Date.parse(instant) : Number.NaN;
  return !Number.isNaN(at) && now >= at;
}

/**
 * Whether the page's own clock has reached `instant`, checked every second and when the tab is shown again. A new
 * instant starts over: a fresh briefing's validUntil reads as not passed until its own time comes.
 */
export function usePassed(instant: string | null): boolean {
  // The instant last seen passed, so a new one reads as not passed with no state reset in an effect
  const [passed, setPassed] = useState<string | null>(null);

  useEffect(() => {
    if (!instant || Number.isNaN(Date.parse(instant))) return;
    const check = () => {
      if (!hasPassed(instant, Date.now())) return;
      setPassed(instant);
      stop();
    };
    // Even the first check runs from a timer: an effect may not set state as it runs
    const first = setTimeout(check, 0);
    const every = setInterval(check, CHECK_MS);
    document.addEventListener("visibilitychange", check);
    function stop() {
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener("visibilitychange", check);
    }
    return stop;
  }, [instant]);

  return instant !== null && passed === instant;
}
