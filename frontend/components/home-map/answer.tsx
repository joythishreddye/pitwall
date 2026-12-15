"use client";

import { useEffect, useRef } from "react";
import { Radio, X } from "lucide-react";
import { WaveformIndicator } from "@/components/chat";
import { getTeamDarkHexColor } from "@/lib/constants/teams";
import type { ChatMessage } from "@/lib/hooks/use-chat";
import { lastExchange, type MapTrack, type Segment } from "@/lib/season-map";
import { cn } from "@/lib/utils";

/**
 * A race the engineer names, in its winner's team colour (the darker shade on the light page, so the line reads;
 * grey for a race not run yet). Pointing at it (a mouse over it, keyboard focus, a tap) sends the lens to its track;
 * leaving lets the lens go.
 */
function RaceName({
  text,
  track,
  color,
  page,
  onPoint,
}: {
  text: string;
  track: number;
  color: string;
  page: boolean;
  onPoint: (track: number | null) => void;
}) {
  return (
    <button
      type="button"
      data-race-name=""
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") onPoint(track);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") onPoint(null);
      }}
      onFocus={() => onPoint(track)}
      onBlur={() => onPoint(null)}
      onClick={() => onPoint(track)}
      style={{ "--race": color } as React.CSSProperties}
      className={cn(
        "cursor-pointer underline decoration-(--race) decoration-2 underline-offset-[0.22em] transition-colors duration-100 ease-out [text-decoration-skip-ink:none]",
        page ? "hover:bg-[color-mix(in_srgb,var(--race)_14%,transparent)]" : "hover:bg-white/10",
      )}
    >
      {text}
    </button>
  );
}

/**
 * The latest question and the engineer's answer. On a laptop it takes the headline's place (`page`: ink on the light
 * page, the question in display type, the answer at reading size), so the engineer speaks in the page's own voice and
 * covers no track; under 1100px it sits inside the dark ask box (`box`). The question stays pinned while the answer
 * scrolls under it, from its first line (it never follows the stream down), and a fade at the foot shows there's more.
 * The races it names point at their tracks on the map (`segments`, from the page's `raceNamer`).
 */
export function Answer({
  messages,
  segments,
  tracks,
  busy,
  error,
  onHide,
  onPoint,
  variant,
}: {
  messages: ChatMessage[];
  /** The answer's text, split where it names a race. */
  segments: Segment[];
  tracks: MapTrack[];
  busy: boolean;
  error: string | null;
  onHide: () => void;
  onPoint: (track: number | null) => void;
  variant: "page" | "box";
}) {
  const { question, answer } = lastExchange(messages);
  const scroller = useRef<HTMLDivElement>(null);

  // A new question shows from its top
  const asked = question?.id;
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [asked]);

  // The fade at the foot shows only while there's more below; written straight to the element (no render)
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const mark = () => {
      el.dataset.more = String(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", mark);
      ro.disconnect();
    };
  }, []);

  const page = variant === "page";
  const waiting = !!answer?.isStreaming && !answer.content;
  const said = !!answer?.content;
  const lost = !!answer && !answer.content && !answer.isStreaming;
  const colorOf = (track: number) => {
    const t = tracks[track];
    if (!t?.winner) return page ? "var(--color-map-soft)" : (t?.color ?? "currentColor");
    return page ? getTeamDarkHexColor(t.winner.teamRef) : t.color;
  };

  return (
    <div
      role="log"
      aria-label="Answers"
      aria-busy={busy}
      data-answer={variant}
      className={cn(
        "flex min-h-0 flex-col",
        page
          ? // One reading column, its Hide at the column's top right
            "h-full max-w-[68ch]"
          : // On a short phone the answers get shorter, so the lens and its label keep their room above the box (32px
            // less than before the field's second line and the headline's room for its descenders: the podium's label
            // clears the box by about 8px at 740 and 844 tall, 28px at 900)
            "mt-2 max-h-[clamp(88px,calc(100svh-652px),228px)] min-[760px]:max-h-[300px]",
      )}
    >
      <div className="flex items-start justify-between gap-4">
        {question &&
          (page ? (
            // One line where it fits, so the answer under it gets about seven lines
            <h2 className="line-clamp-2 font-display text-[clamp(22px,1.65vw,26px)] leading-[1.05] font-extrabold tracking-[-0.01em] text-balance text-map-ink">
              {question.content}
            </h2>
          ) : (
            <p className="font-display text-[16px] leading-tight font-bold tracking-[0.03em] text-pw-strong">
              {question.content}
            </p>
          ))}
        {page && (
          <button
            type="button"
            onClick={onHide}
            aria-label="Hide the answer"
            className="-my-2.5 -mr-2.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-map-soft transition-colors duration-100 ease-out hover:text-map-ink"
          >
            <X className="h-[22px] w-[22px]" strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        ref={scroller}
        // A drag at the answers' end doesn't carry on into the page
        className={cn(
          "min-h-0 flex-1 overflow-y-auto overscroll-contain data-[more=true]:[mask-image:linear-gradient(to_bottom,black_calc(100%-40px),transparent)]",
          page ? "mt-3 pr-2" : "mt-1.5",
        )}
      >
        <div className={cn("flex", page ? "gap-3.5" : "gap-2.5")}>
          {page && (
            <span
              aria-hidden="true"
              className="slant mt-[5px] flex h-[20px] w-[26px] shrink-0 items-center justify-center bg-pw-red [--slant:5px]"
            >
              <Radio className="h-[12px] w-[12px] text-pw-on-red" strokeWidth={2.6} />
            </span>
          )}
          <div className="min-w-0">
            {waiting ? (
              <p
                className={cn(
                  "flex items-center gap-2.5",
                  page ? "text-[17px] text-map-soft" : "text-[16px] text-pw-muted",
                )}
              >
                <WaveformIndicator isAnimating className={cn("h-4 w-[31px]", page ? "text-pw-red" : "text-pw-red-text")} />
                Transmitting…
              </p>
            ) : said || lost ? (
              <p
                className={cn(
                  "whitespace-pre-line",
                  page
                    ? "text-[17px] leading-[1.5] text-map-ink"
                    : "text-[16px] leading-relaxed text-pw-text",
                )}
              >
                {lost
                  ? "No answer came back. Try asking again."
                  : segments.map((s, i) =>
                      s.track == null ? (
                        s.text
                      ) : (
                        <RaceName key={i} text={s.text} track={s.track} color={colorOf(s.track)} page={page} onPoint={onPoint} />
                      ),
                    )}
              </p>
            ) : null}
            {error && (
              <p role="alert" className={cn("mt-2", page ? "text-[16px] font-medium text-pw-red-text" : "text-[15px] text-pw-red-text")}>
                {error}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
