"use client";

import { ChevronRight, CornerDownRight, Radio } from "lucide-react";
import { WaveformIndicator } from "@/components/chat/WaveformIndicator";
import { SlantFace } from "@/components/ui/slant-face";
import { cn } from "@/lib/utils";

export const ASK_ID = "race-ask";

/** The engineer's ask box: a line to type in, and under it the race's own questions, one at a time. */
export function RaceAsk({
  value,
  offer,
  index,
  count,
  busy,
  retry,
  suggestionRef,
  onType,
  onAsk,
  onOffer,
  onNext,
}: {
  value: string;
  /** The question on offer, or null when the race has none */
  offer: string | null;
  index: number;
  count: number;
  busy: boolean;
  /** The last question got no answer, and Ask sends it again */
  retry: boolean;
  suggestionRef: React.RefObject<HTMLButtonElement | null>;
  onType: (text: string) => void;
  onAsk: () => void;
  onOffer: () => void;
  onNext: () => void;
}) {
  return (
    <section
      aria-label="Ask the AI race engineer"
      className="w-full max-w-[440px] min-w-0 justify-self-end max-[760px]:self-center max-[760px]:justify-self-start"
    >
      <label
        htmlFor={ASK_ID}
        className="mb-[11px] flex items-center gap-2.5 text-[16px] leading-[1.3] font-semibold max-[760px]:mb-[9px] max-[760px]:gap-2 max-[760px]:text-[15px]"
      >
        <span
          aria-hidden="true"
          className="slant grid h-[22px] w-7 flex-none place-items-center bg-pw-red text-pw-on-red [--slant:5px] max-[760px]:h-5 max-[760px]:w-[25px]"
        >
          <Radio className="size-3.5 [&>circle]:fill-current" strokeWidth={2.4} />
        </span>
        Your AI race engineer
      </label>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAsk();
        }}
        // The ring goes round the field and Ask together while either has the focus
        className="relative flex h-[53px] bg-pw-panel focus-within:outline-2 focus-within:outline-offset-3 focus-within:outline-map-ink max-[760px]:h-12"
      >
        <input
          id={ASK_ID}
          name="question"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={2000}
          data-ring-frame=""
          value={value}
          placeholder="Ask about the race"
          onChange={(e) => onType(e.target.value)}
          className="w-full min-w-0 flex-1 bg-transparent pr-[7px] pl-[15px] text-[16px] leading-[1.2] font-medium caret-map-ink placeholder:text-map-soft max-[760px]:pl-3"
        />
        <button
          type="submit"
          // Marked busy while an answer comes, not disabled: a disabled button loses its focus to the page
          aria-disabled={busy}
          data-ring-inside=""
          className="group flex min-w-[81px] flex-none cursor-pointer font-display text-[21px] leading-none font-extrabold text-pw-on-red [--slant:12px] aria-disabled:cursor-not-allowed max-[1120px]:min-w-[72px] max-[760px]:min-w-[76px] max-[760px]:text-[20px]"
        >
          <SlantFace start className="justify-center bg-pw-red pr-[13px] pl-[23px] group-hover:bg-[color-mix(in_srgb,var(--color-pw-red)_85%,black)]">
            <span className={cn("relative", busy && "text-transparent")}>
              {retry ? "Retry" : "Ask"}
              {busy ? (
                <WaveformIndicator
                  isAnimating
                  className="absolute top-1/2 left-1/2 h-4 w-[31px] -translate-x-1/2 -translate-y-1/2 text-pw-on-red"
                />
              ) : null}
            </span>
          </SlantFace>
        </button>
      </form>
      {offer ? (
        <div className="flex min-h-[47px] items-center gap-2 max-[760px]:min-h-[45px] max-[760px]:gap-1.5">
          <button
            ref={suggestionRef}
            type="button"
            onClick={onOffer}
            className="group flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-[7px] text-left text-[14px] leading-[1.23] font-medium text-pw-secondary max-[1120px]:text-[13px] max-[760px]:gap-[5px] max-[370px]:text-[12px]"
          >
            <CornerDownRight className="size-[17px] flex-none max-[760px]:size-[15px]" strokeWidth={1.8} aria-hidden="true" />
            <span className="group-hover:underline group-hover:underline-offset-3">{offer}</span>
          </button>
          {count > 1 ? (
            <button
              type="button"
              onClick={onNext}
              aria-label={`Next question. Showing ${index + 1} of ${count}`}
              className="flex min-h-11 min-w-[55px] flex-none cursor-pointer items-center justify-end gap-[5px] text-[13px] leading-none font-medium text-map-soft tabular-nums hover:text-map-ink max-[760px]:min-w-[50px] max-[760px]:text-[12px]"
            >
              {index + 1} / {count}
              <ChevronRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : (
        <div className="min-h-[47px]" />
      )}
    </section>
  );
}
