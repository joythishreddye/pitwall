"use client";

import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";

const AUTO_RETRY_SECONDS = 15;
const MAX_AUTO_RETRIES = 4;

/**
 * Shown when race data can't reach the page. Retries on its own a few times
 * with a visible countdown, then leaves the call to the reader. `message`
 * says what's missing when only part of the page's data failed.
 */
export function DataLinkDown({
  onRetry,
  isRetrying,
  message = "Race data isn't reaching the pit wall right now.",
}: {
  onRetry: () => void;
  isRetrying: boolean;
  message?: string;
}) {
  const [attempts, setAttempts] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(AUTO_RETRY_SECONDS);
  const autoRetrying = attempts < MAX_AUTO_RETRIES;

  useEffect(() => {
    if (!autoRetrying || isRetrying) return;
    const timer = setTimeout(() => {
      if (secondsLeft <= 1) {
        setAttempts((n) => n + 1);
        setSecondsLeft(AUTO_RETRY_SECONDS);
        onRetry();
      } else {
        setSecondsLeft((s) => s - 1);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft, autoRetrying, isRetrying, onRetry]);

  const retryNow = () => {
    setAttempts(0);
    setSecondsLeft(AUTO_RETRY_SECONDS);
    onRetry();
  };

  // Announced only when the phase changes, never on each countdown tick
  const liveMessage = isRetrying
    ? "Reconnecting to race data."
    : autoRetrying
      ? "Race data link lost. Retrying automatically."
      : "Still no signal. Use Retry now to try again.";

  return (
    <div
      data-testid="data-link-down"
      className="max-w-xl border border-pw-rule border-l-[3px] border-l-pw-red bg-pw-panel px-6 py-6 font-body"
    >
      <p role="status" className="sr-only">
        {liveMessage}
      </p>
      <p className="flex items-center gap-2 font-display text-[14px] font-bold tracking-[0.12em] text-pw-red-text">
        <span className="h-2 w-2 rounded-full bg-pw-red" aria-hidden="true" />
        DATA LINK LOST
      </p>
      <p className="mt-2 text-[16px] text-pw-text">{message}</p>
      <p className="mt-1 text-[14px] text-pw-muted" aria-hidden="true">
        {isRetrying ? (
          "Reconnecting…"
        ) : autoRetrying ? (
          <>
            Retrying in <span className="font-num">{secondsLeft}s</span>.
          </>
        ) : (
          "Still no signal. Try again in a minute."
        )}
      </p>
      <button
        type="button"
        onClick={retryNow}
        disabled={isRetrying}
        className="group mt-5 inline-flex min-h-11 cursor-pointer font-display text-[16px] font-bold italic tracking-[0.06em] text-pw-strong [--slant:8px] disabled:cursor-not-allowed disabled:text-pw-muted"
      >
        <SlantFace className="min-h-11 gap-2 bg-pw-raised px-5 transition-colors duration-100 ease-out group-hover:bg-pw-chip-hover group-disabled:bg-pw-raised">
          <RefreshCw className={`h-4 w-4 ${isRetrying ? "animate-spin" : ""}`} aria-hidden="true" />
          RETRY NOW
        </SlantFace>
      </button>
    </div>
  );
}
