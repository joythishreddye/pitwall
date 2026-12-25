"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { WaveformIndicator } from "@/components/chat/WaveformIndicator";

/** A question on the page and what has come back for it so far. */
export interface Said {
  id: string;
  question: string;
  answer: string;
  /** Still coming from the chat */
  busy: boolean;
  /** Why no answer (or no more of it) came */
  error: string | null;
}

/** The headline's biggest size: a share of the words' height on a laptop, of the screen's width on a phone. */
const biggest = (room: HTMLElement) =>
  window.innerWidth <= 760 ? Math.min(54, window.innerWidth * 0.122) : Math.min(142, room.clientHeight * 0.69);

/**
 * The race in one line with the lap under the hand beneath it, or the engineer's answer in the same place. The headline
 * takes the whole width it's given, whatever its length; a saved answer shrinks a little to fit, a long one scrolls.
 * What's sized here has no transition: under reduced motion every element gets a very short one (globals.css), and a
 * size read while it runs is still the old one.
 */
export function Words({
  name,
  headline,
  line,
  said,
  onHide,
  children,
}: {
  /** The race's name, read before the headline by a screen reader (it stands above the flag on screen) */
  name: string | null;
  headline: string;
  line: string;
  said: Said | null;
  onHide: () => void;
  /** What stands under the line when a race can't be shown (a way to try again) */
  children?: React.ReactNode;
}) {
  const room = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const reply = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const box = room.current;
    const h = title.current;
    if (!box || !h) return;
    const fit = () => {
      h.style.fontSize = "100px";
      const has = h.getBoundingClientRect().width;
      if (has && box.clientWidth) {
        h.style.fontSize = `${Math.max(24, Math.min(biggest(box), ((box.clientWidth - 3) * 100) / has))}px`;
      }
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    // The words are measured before the page is painted, so its font may only start to load after that, and it's wider
    // than the one that stands in for it
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      watch.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, [headline]);

  // An answer starts at its first line; only words that are all there are sized to fit, so a coming one never jumps
  const id = said?.id;
  const settled = said ? !said.busy : false;
  useLayoutEffect(() => {
    const box = reply.current;
    const inner = scroll.current;
    if (!box || !inner) return;
    const h = inner.querySelector("h2");
    const p = inner.querySelector("p");
    if (!h || !p) return;
    const fit = () => {
      h.style.fontSize = p.style.fontSize = "";
      if (settled) {
        const small = window.innerWidth <= 760;
        let q = parseFloat(getComputedStyle(h).fontSize);
        let a = parseFloat(getComputedStyle(p).fontSize);
        const [leastA, leastQ] = small ? [13, 19] : [14, 23];
        for (let i = 0; i < 16 && inner.scrollHeight > box.clientHeight + 1 && (a > leastA || q > leastQ); i++) {
          a = Math.max(leastA, a - 0.5);
          q = Math.max(leastQ, q - 1);
          p.style.fontSize = `${a}px`;
          h.style.fontSize = `${q}px`;
        }
      }
      inner.dataset.more = String(inner.scrollHeight - inner.clientHeight - inner.scrollTop > 2);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    const mark = () => {
      inner.dataset.more = String(inner.scrollHeight - inner.clientHeight - inner.scrollTop > 2);
    };
    inner.addEventListener("scroll", mark, { passive: true });
    return () => {
      watch.disconnect();
      inner.removeEventListener("scroll", mark);
    };
  }, [id, settled, said?.answer]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [id]);

  return (
    <div ref={room} className="relative flex min-h-0 min-w-0 items-center self-stretch">
      <div className={said ? "invisible w-full min-w-0" : "w-full min-w-0"}>
        <h1
          ref={title}
          className="w-max font-display transition-none text-[clamp(48px,6.15vw,136px)] leading-[.98] font-extrabold tracking-[-.03em] whitespace-nowrap max-[760px]:text-[42px] max-[760px]:tracking-[-.025em]"
        >
          {name ? <span className="sr-only">{name}: </span> : null}
          {headline}
        </h1>
        <p className="mt-[13px] min-h-[1.37em] text-[clamp(16px,1.03vw,20px)] leading-[1.37] font-medium text-map-soft max-[760px]:mt-[9px] max-[760px]:min-h-[2.68em] max-[760px]:text-[15px] max-[760px]:leading-[1.34] max-[760px]:text-balance max-[370px]:text-[14px]">
          {line}
        </p>
        {children}
      </div>

      {said ? (
        <section aria-label="The race engineer's answer" ref={reply} className="absolute inset-x-0 inset-y-0.5 flex min-h-0 items-center">
          <div
            ref={scroll}
            // Tab reaches it while there's more to read
            tabIndex={0}
            data-ring-inside=""
            className="max-h-full w-full overflow-auto overscroll-contain py-1 pr-2 [scrollbar-width:thin] data-[more=true]:mask-b-from-[calc(100%-28px)] focus-visible:data-[more=true]:mask-none max-[760px]:pr-0"
          >
            <div className="flex w-fit max-w-full items-center gap-3 max-[760px]:gap-1">
              <h2 className="min-w-0 font-display transition-none text-[clamp(27px,2.35vw,46px)] leading-[1.02] font-extrabold tracking-[-.018em] break-words max-[760px]:text-[24px] max-[760px]:leading-[1.05]">
                {said.question}
              </h2>
              <button
                type="button"
                onClick={onHide}
                aria-label="Close the answer and go back to the whole race"
                className="group -my-[5px] grid size-11 flex-none cursor-pointer place-items-center max-[760px]:-my-2"
              >
                <svg
                  viewBox="0 0 32 32"
                  className="size-[30px] fill-none stroke-current group-hover:[&_circle]:fill-map-ink group-hover:[&_path]:stroke-map-chalk max-[760px]:size-[25px]"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <circle cx="16" cy="16" r="14.5" strokeWidth="1.3" />
                  <path d="M10.5 10.5l11 11M21.5 10.5l-11 11" strokeWidth="1.8" />
                </svg>
              </button>
            </div>
            {said.answer || !said.busy ? (
              <p className="mt-[9px] max-w-[98ch] transition-none text-[clamp(15px,1.04vw,19px)] leading-[1.42] font-medium text-pretty break-words whitespace-pre-line text-pw-secondary max-[760px]:mt-[7px] max-[760px]:text-[14px] max-[760px]:leading-[1.32]">
                {said.answer || (said.error ? "" : "No answer came back. Try asking again.")}
              </p>
            ) : (
              <p className="mt-[9px] flex items-center gap-2.5 text-[clamp(15px,1.04vw,19px)] leading-[1.42] font-medium text-map-soft">
                <WaveformIndicator isAnimating className="h-4 w-[31px] text-pw-red" />
                Transmitting…
              </p>
            )}
            {said.error ? (
              <p role="alert" className="mt-1 text-[15px] leading-[1.42] font-medium text-pw-red-text">
                {said.error}
              </p>
            ) : null}
          </div>
        </section>
      ) : null}
      {/* Said once, when it's all there: a coming answer read word by word can't be followed */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {said && !said.busy && said.answer ? `${said.question} ${said.answer}` : ""}
      </p>
    </div>
  );
}
