"use client";

import { useRef } from "react";
import { Radio, X } from "lucide-react";
import { WaveformIndicator } from "@/components/chat/WaveformIndicator";
import { SlantFace } from "@/components/ui/slant-face";
import { ASK_BOX_ID } from "@/lib/home";
import { cn } from "@/lib/utils";

/**
 * The engineer's ask box: small and dark at the map's bottom right (`data-dark` keeps the shell's dark colours on the
 * light page), stuck to the foot of a phone's screen. One line to type in; an empty Ask sends what the field offers.
 * The answer opens over the field (`children`).
 */
export function AskBox({
  value,
  given,
  offer,
  retry,
  busy,
  open,
  inputRef,
  onDraft,
  onAsk,
  onHide,
  children,
}: {
  value: string;
  /** The page put the words there (a track's question, or the one just asked): a first click picks them all. */
  given: boolean;
  offer: string;
  retry: boolean;
  busy: boolean;
  open: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDraft: (text: string) => void;
  onAsk: () => void;
  onHide: () => void;
  children: React.ReactNode;
}) {
  const justFocused = useRef(false);
  return (
    <div
      id={ASK_BOX_ID}
      data-dark=""
      // Focus lands on the box itself when the answer is put away with the focus in it
      data-ring-inside=""
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) onHide();
      }}
      className="pointer-events-auto sticky bottom-0 z-4 scroll-mt-4 bg-map-ink py-4 pr-4 pl-[18px] text-map-paper min-[760px]:relative min-[760px]:z-3"
    >
      <p className="flex items-center gap-2.5 text-[15px] text-map-who">
        <span
          aria-hidden="true"
          className="slant grid h-[22px] w-7 place-items-center bg-pw-red text-pw-on-red [--slant:5px]"
        >
          <Radio className="size-[13px] [&>circle]:fill-current" strokeWidth={2.6} />
        </span>
        Your AI race engineer
      </p>
      {open ? (
        <button
          type="button"
          onClick={onHide}
          aria-label="Hide the answer"
          data-hide=""
          className="absolute top-[5px] right-[3px] grid size-11 cursor-pointer place-items-center text-map-who transition-colors duration-100 ease-out hover:text-pw-strong"
        >
          <X className="size-[18px]" strokeWidth={2.2} aria-hidden="true" />
        </button>
      ) : null}

      {children}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAsk();
        }}
        // As in the mockup, the ring goes round the field and Ask together while either has the focus, on a click too.
        // For the keyboard Ask's own ring lies on it and adds a line down Ask's left side, so the two can be told apart
        className="mt-3 flex items-stretch bg-map-field focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-white"
      >
        <label htmlFor="ask-input" className="sr-only">
          Ask the race engineer
        </label>
        <input
          ref={inputRef}
          id="ask-input"
          name="question"
          type="text"
          autoComplete="off"
          enterKeyHint="send"
          maxLength={2000}
          data-ring-frame=""
          value={value}
          placeholder={offer}
          onChange={(e) => onDraft(e.target.value)}
          onFocus={() => {
            justFocused.current = true;
          }}
          onClick={(e) => {
            const el = e.currentTarget;
            if (justFocused.current && given && el.selectionStart === el.selectionEnd) el.select();
            justFocused.current = false;
          }}
          className="min-h-[52px] min-w-0 flex-1 text-ellipsis bg-transparent px-3.5 text-[16px] text-pw-strong placeholder:text-map-field-hint"
        />
        <button
          type="submit"
          // Marked busy while an answer comes, not disabled: a disabled button loses its focus to the page
          aria-disabled={busy}
          className="group flex shrink-0 cursor-pointer font-display text-[19px] leading-none font-extrabold tracking-[0.04em] text-pw-on-red [--slant:12px] aria-disabled:cursor-not-allowed"
        >
          {/* The slant is on a face inside, so the button's own focus ring isn't cut off with it */}
          <SlantFace start className="justify-center bg-pw-red pr-[26px] pl-[30px]">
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
    </div>
  );
}
