"use client";

import { useEffect, useRef } from "react";
import { ChevronDown, X } from "lucide-react";
import { WaveformIndicator } from "@/components/chat";
import type { ChatMessage } from "@/lib/hooks/use-chat";
import { lastExchange, type MapTrack, type Segment } from "@/lib/season-map";
import { cn } from "@/lib/utils";

/**
 * A race the engineer names, in its winner's team colour (grey for a race not run yet), on the box's dark material.
 * Pointing at it (a mouse over it, keyboard focus, a tap) sends the lens to its track; leaving lets the lens go.
 */
function RaceName({
  text,
  track,
  color,
  onPoint,
}: {
  text: string;
  track: number;
  color: string;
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
      className="cursor-pointer underline decoration-(--race) decoration-2 underline-offset-[0.22em] transition-colors duration-100 ease-out [text-decoration-skip-ink:none] hover:bg-white/10"
    >
      {text}
    </button>
  );
}

/**
 * The latest question and the engineer's answer, on the ask box's dark material at every size: on a laptop in the
 * headline's place, on a surface that butts the box (`page`: the question in display type as its header, in line with
 * the box's, the answer at speech size in one column 60ch wide, Hide at the surface's top right), so the box reads as
 * widening to answer where you asked and covers no track (the craft pass, round 3, S2); under 1100px inside the box
 * itself (`box`). An answer longer than the box's height marks the surface tall (`data-tall`), which takes it down to
 * the page's foot (his pick, round 5: (b2)) until the next question. The question stays pinned while the answer
 * scrolls under it, from its first line (it never follows the stream down); only while there's more below does a fade
 * at the foot and a chevron say so. The races it names point at their tracks on the map (`segments`, from the page's
 * `raceNamer`).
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

  // A new question shows from its top, at the box's height: the mark below takes it down again if it needs the room
  const asked = question?.id;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = 0;
    el.closest("[data-answer-surface]")?.removeAttribute("data-tall");
  }, [asked]);

  // The fade at the foot shows only while there's more below; written straight to the elements (no render). On a
  // laptop an answer longer than the box's height marks its surface tall the first time it overflows, and the mark
  // stays till the next question: cleared here, the grown room holding the rest would read as fitting, shrink and
  // overflow again
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const surface = el.closest<HTMLElement>("[data-answer-surface]");
    const mark = () => {
      const over = el.scrollHeight - el.clientHeight;
      el.dataset.more = String(over - el.scrollTop > 2);
      if (surface && over > 2 && !surface.hasAttribute("data-tall")) surface.dataset.tall = "";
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
  // No answer came back: it ended empty, or a reload mid-answer left the question alone (the tab keeps only finished
  // messages, use-chat.ts: Claude review, Dec 16). A failed ask says so in its alert instead
  const lost = !!question && !said && !answer?.isStreaming && !busy && !error;
  const colorOf = (track: number) => tracks[track]?.color ?? "currentColor";

  return (
    <div
      role="log"
      aria-label="Answers"
      aria-busy={busy}
      data-answer={variant}
      className={cn(
        "group/answer relative flex min-h-0 flex-col",
        page
          ? // The surface's whole width, so Hide sits at its top right and the scroller spans it (its ring, its fade and
            // the chevron with it); only the text keeps to one column
            "h-full"
          : // On a short phone the answers get shorter, so the lens and its label keep their room above the box (32px
            // less than before the field's second line and the headline's room for its descenders: the podium's label
            // clears the box by about 8px at 740 and 844 tall, 28px at 900)
            "mt-2 max-h-[clamp(88px,calc(100svh-652px),228px)] min-[760px]:max-h-[300px]",
      )}
    >
      {/* On a laptop the question's row is as tall as the box's header row beside it, so the two read as one header */}
      <div className={cn("flex justify-between gap-4", page ? "min-h-9 items-center" : "items-start")}>
        {question &&
          (page ? (
            // One line where it fits, so the answer under it gets about six lines
            <h2 className="line-clamp-2 min-w-0 font-display text-[clamp(22px,1.65vw,26px)] leading-[1.05] font-extrabold tracking-[-0.01em] text-balance break-words text-pw-strong">
              {question.content}
            </h2>
          ) : (
            // Two lines at most, so a long question can't take the short phone's whole answer room (Codex review, Dec 16)
            <p className="line-clamp-2 min-w-0 font-display text-[16px] leading-tight font-bold tracking-[0.03em] break-words text-pw-strong">
              {question.content}
            </p>
          ))}
        {page && (
          <button
            type="button"
            onClick={onHide}
            aria-label="Hide the answer"
            className="-my-1 -mr-2.5 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center self-start text-pw-muted transition-colors duration-100 ease-out hover:text-pw-strong"
          >
            <X className="h-[22px] w-[22px]" strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        ref={scroller}
        // A drag at the answers' end doesn't carry on into the page. Tab reaches it, so the keyboard can scroll a long
        // answer; focused, its ring is drawn inside (globals.css, focus ring 5), 4px of padding keeping it off the first
        // letters (the box moved out by as much, so the words stay put; in the ask box on both sides, since its lines reach
        // the right edge too), and the fade lifts, since the fade's mask would
        // hide the ring (and so it does while a race name inside has the keyboard's focus, which the fade would dim)
        data-ring-inside=""
        tabIndex={0}
        className={cn(
          "-ml-1 min-h-0 flex-1 overflow-y-auto overscroll-contain pl-1 data-[more=true]:[mask-image:linear-gradient(to_bottom,black_calc(100%-40px),transparent)] focus-visible:data-[more=true]:[mask-image:none] has-[:focus-visible]:data-[more=true]:[mask-image:none]",
          page ? "mt-1 pr-2" : "-mr-1 mt-1.5 pr-1",
        )}
      >
        {/* No chip of its own: the box's chip, in the header beside it, names the speaker for the whole band. The
            waiting line and the answer are two nodes (their keys): one node for both carried the waiting line's grey
            into the answer under reduced motion, whose 0.01ms transitions on every property (globals.css) hold a
            changed colour at its old value until the next frame, and a still page may draw none */}
        {/* On a laptop the answer is at speech size by window (18px up to 1295px wide, 20 at 1440, 22 from 1583: critic
            4's change 2), one column 60ch wide in its own size (about 70 characters a line); the alert keeps its 16px */}
        <div className={cn("min-w-0", page && "max-w-[60ch] text-[clamp(18px,1.39vw,22px)]")}>
          {waiting ? (
            <p key="waiting" className={cn("flex items-center gap-2.5 text-pw-muted", !page && "text-[16px]")}>
              <WaveformIndicator isAnimating className="h-4 w-[31px] text-pw-red-text" />
              Transmitting…
            </p>
          ) : said || lost ? (
            <p
              key="said"
              className={cn(
                "whitespace-pre-line break-words",
                page ? "leading-[1.5] text-pw-text" : "text-[16px] leading-relaxed text-pw-text",
              )}
            >
              {lost
                ? "No answer came back. Try asking again."
                : segments.map((s, i) =>
                    s.track == null ? (
                      s.text
                    ) : (
                      <RaceName key={i} text={s.text} track={s.track} color={colorOf(s.track)} onPoint={onPoint} />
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
      {/* More below: with the fade, a chevron at the foot's right (on a laptop the surface's), only while there's more to scroll */}
      <ChevronDown
        aria-hidden="true"
        strokeWidth={2.4}
        className="pointer-events-none absolute right-0 bottom-0 h-[18px] w-[18px] text-pw-muted opacity-0 group-has-[[data-more=true]]/answer:opacity-100"
      />
    </div>
  );
}
