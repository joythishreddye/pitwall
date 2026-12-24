"use client";

import { useEffect } from "react";
import { WaveformIndicator } from "@/components/chat/WaveformIndicator";
import { stripMarkdown } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The engineer's answer, inside the ask box over its field (the question stands in the field). Its place is always in
 * the page, closed to nothing, so opening it eases the box taller as the mockup's does; the map never moves. A long
 * answer scrolls here from its first line (it never follows the stream down), fading at the foot while there's more.
 */
export function Answer({
  asked,
  answer,
  open,
  busy,
  error,
  threadRef,
}: {
  /** The latest question's id: a new one shows its answer from the top. */
  asked: string | null;
  answer: { content: string; isStreaming?: boolean } | null;
  open: boolean;
  busy: boolean;
  error: string | null;
  threadRef: React.RefObject<HTMLDivElement | null>;
}) {
  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = 0;
  }, [asked, threadRef]);

  // Written straight to the element: scrolling an answer renders nothing
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const mark = () => {
      el.dataset.more = String(el.scrollHeight - el.clientHeight - el.scrollTop > 2);
    };
    el.addEventListener("scroll", mark, { passive: true });
    const watch = new ResizeObserver(mark);
    watch.observe(el);
    if (el.firstElementChild) watch.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", mark);
      watch.disconnect();
    };
  }, [threadRef]);

  const said = answer?.content ? stripMarkdown(answer.content) : "";
  // No answer came back: it ended empty, or a reload mid-answer left the question alone (the tab keeps only finished
  // messages, use-chat.ts). A failed ask says so in its alert instead
  const lost = !!asked && !said && !answer?.isStreaming && !busy && !error;

  return (
    <div
      ref={threadRef}
      data-thread=""
      data-ring-inside=""
      role="log"
      aria-label="Answers"
      aria-busy={busy}
      inert={!open}
      // Tab reaches it, so the keyboard can scroll a long answer
      tabIndex={open ? 0 : -1}
      className={cn(
        "mt-3 overflow-y-auto overscroll-contain text-[16px] leading-[1.5] transition-[max-height] duration-[350ms] ease-[ease] data-[more=true]:[mask-image:linear-gradient(to_bottom,black_calc(100%-36px),transparent)] focus-visible:data-[more=true]:[mask-image:none]",
        // On a phone it stops under the lens's label (42% of the screen, the lens's radius), so the race stays in view;
        // on a laptop under the map's tracks (season-map.tsx sets the room it leaves)
        open
          ? "max-h-[max(120px,calc(58svh-268px))] min-[760px]:max-h-[min(340px,var(--answer-room,340px))]"
          : "max-h-0",
      )}
    >
      <div className="min-w-0 break-words">
        {said || lost ? (
          <p className="whitespace-pre-line">{lost ? "No answer came back. Try asking again." : said}</p>
        ) : busy ? (
          <p className="flex items-center gap-2.5 text-map-who">
            <WaveformIndicator isAnimating className="h-4 w-[31px] text-pw-red-text" />
            Transmitting…
          </p>
        ) : null}
        {error ? (
          <p role="alert" className={cn("text-pw-red-text", said && "mt-2")}>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
