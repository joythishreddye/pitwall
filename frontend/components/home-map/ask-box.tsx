"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import Link from "next/link";
import { Radio, X } from "lucide-react";
import { WaveformIndicator } from "@/components/chat/WaveformIndicator";
import { SlantFace } from "@/components/ui/slant-face";
import { ASK_BOX_ID } from "@/lib/home";
import { shortQuestion } from "@/lib/season-map";
import { cn } from "@/lib/utils";

/** How much the answers add to the ask box now: its height less this is its height with nothing asked. */
export function answerHeight(box: Element): number {
  let h = 0;
  for (const part of box.querySelectorAll<HTMLElement>(':scope > [data-thread]')) h += part.offsetHeight;
  return h;
}

/**
 * Marks the field one line or two (`data-lines`), counted from the mirror's text, so one line can sit on its middle:
 * the distinct tops of its line boxes, leaving out empty ones (a wrapped line can end in one of its own).
 */
function markLines(field: HTMLElement | null, text: HTMLElement | null) {
  if (!field || !text) return;
  const tops = new Set<number>();
  for (const r of text.getClientRects()) if (r.width > 1) tops.add(Math.round(r.top));
  field.dataset.lines = tops.size > 1 ? "2" : "1";
}

/**
 * The engineer's ask box on the homepage map: dark on the light page (data-dark keeps the shell's dark colours). The
 * page owns the thread (home-map.tsx): on a laptop the answer takes the headline's place, so this box is the
 * question field alone; under 1100px the answer opens inside it (`thread`). A click on a track fills the field with
 * that race's question, which types in line by line as a red line sweeps under it and the box's edge flashes red with
 * the lens's ring. An empty field asks what it offers
 * (`placeholder`, which fades in when it changes to what the reader points at; the page's own offer, `own`, shows at
 * once) when that's a question
 * (`askable`); after a failed ask the question comes back as text and the button reads Retry. From 1100px the
 * engineer's line sits inside, under the header, at speech size (`line`: the craft pass, round 3, S1), so the line and
 * the box read as one speaker; both of the map's floor checks read this box, so the map keeps clear of it.
 */
export function AskBox({
  draft,
  onDraft,
  placeholder,
  own,
  askable,
  onAsk,
  busy,
  failed,
  answered,
  thread,
  onHide,
  inputRef,
  filled,
  keyed = false,
  line = null,
}: {
  draft: string;
  onDraft: (text: string) => void;
  placeholder: string;
  /**
   * The field offers the page's own words: the plain words, then the season's offer once it's in (or a track's question
   * that reads the same). A change among them shows at once, so a slow load never leaves the offer half faded in (the UI
   * gate, Dec 16); what the reader points at, or a follow-up, fades in.
   */
  own: boolean;
  askable: boolean;
  onAsk: (question: string) => void;
  busy: boolean;
  /** The question whose answer failed: back in the field until the reader types something else. */
  failed: string | null;
  /**
   * The answer is in, whole: not still coming, failed or lost. The follow-up line waits for it, and goes by this rather
   * than `failed`, which a reader who empties the field after a failed ask clears (Claude review, Dec 16).
   */
  answered: boolean;
  /** The answer, shown inside the box under 1100px (null when there's none to show). */
  thread: React.ReactNode;
  onHide: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  /** How many times a click on a track has filled the field: each plays the typing and the sweep again. */
  filled: number;
  /** The map's lens has opened: the radio chip keys up once (the entrance's last beat). */
  keyed?: boolean;
  /**
   * The engineer's line, shown here from 1100px (under it the line sits under the headline). Unseen while an answer is
   * open, its room kept, so the box never changes height under the map.
   */
  line?: React.ReactNode;
}) {
  // The failed question stands in the field until the reader changes it
  const value = draft || failed || "";
  const retry = !!failed && value === failed;
  const short = shortQuestion(placeholder);

  // One line of text sits on the field's middle line, level with Ask; two fill the field (the craft pass, round 3, L5:
  // a one-line offer sat 13px above Ask's word). Counted from the mirror, which always holds what the field shows: after
  // each change, before it's drawn, and as the box's width changes. Unmarked (before the page is live) counts as one
  const field = useRef<HTMLDivElement>(null);
  const shown = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => markLines(field.current, shown.current), [value, placeholder]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const ro = new ResizeObserver(() => markLines(el, shown.current));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const submit = (event?: React.FormEvent) => {
    event?.preventDefault();
    if (busy) return;
    const question = value.trim() || (askable ? placeholder : "");
    if (!question) {
      inputRef.current?.focus();
      return;
    }
    onAsk(question);
  };

  return (
    <div
      id={ASK_BOX_ID}
      data-dark=""
      // Focus can land on the box itself: where the answer inside it is put away with focus in it (home-map.tsx). Its
      // ring is drawn inside the box, on the dark (globals.css, focus ring 5): outside, the white ring on the light page
      // couldn't be seen
      data-ring-inside=""
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape" && thread) onHide();
      }}
      className="relative scroll-mt-4 bg-map-ink px-4 pt-3 pb-4 font-body text-pw-text md:px-5 md:pb-5"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2.5 font-display text-[17px] font-bold tracking-[0.07em] text-pw-strong italic md:text-[18px]">
          <span aria-hidden="true" className="relative flex">
            {keyed && (
              // The lens has landed: a red flash runs out from the chip once and fades (none under reduced motion)
              <span
                data-chip-key=""
                className="slant absolute inset-0 animate-chip-key bg-pw-red [--slant:5px] motion-reduce:hidden"
              />
            )}
            <span className="slant relative flex h-[22px] w-7 items-center justify-center bg-pw-red [--slant:5px]">
              <Radio className="h-[13px] w-[13px] text-pw-on-red" strokeWidth={2.6} />
            </span>
          </span>
          YOUR AI RACE ENGINEER
        </p>
        <div className="flex items-center gap-1">
          {/* A 44px target on every pointer; from 1100px it reaches 4px into the box's padding and the line's margin
              (-my-1), so the header row is 36px and the box no taller than the headline's old column */}
          <Link
            href="/chat"
            className="flex min-h-11 cursor-pointer items-center text-[15px] text-pw-muted underline decoration-pw-rule underline-offset-2 transition-colors duration-100 ease-out hover:text-pw-strong min-[1100px]:-my-1"
          >
            Open the chat
          </Link>
          {thread && (
            <button
              type="button"
              onClick={onHide}
              aria-label="Hide the answer"
              data-hide=""
              // On a laptop the answer sits in the headline's place, with its own Hide
              className="-mr-2.5 flex h-11 w-11 cursor-pointer items-center justify-center text-pw-muted transition-colors duration-100 ease-out hover:text-pw-strong min-[1100px]:hidden"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {line && (
        // From 1100px the engineer's line. While an answer is open beside the box, the line holds its room unseen and a
        // quieter one says what's next in its place (the craft pass, round 3, U5: the room read as a dead band), so the
        // box keeps its height; it waits till the answer is in (critic 4: beside a waiting or failed answer it said two
        // things at once). Smaller than the answer, at the foot of the room, just over the field it invites (round 5:
        // level with the answer's first line, it read as a second answer). The line's top margin collapses through this
        // box and it has none below, so bottom-0 is its last line's foot
        <div className="relative hidden min-[1100px]:block">
          <div className={cn(thread && "invisible")}>{line}</div>
          {thread && !busy && answered && (
            <p
              data-follow-up=""
              className="absolute inset-x-0 bottom-0 text-[17px] leading-[1.35] font-medium text-pw-muted"
            >
              <span className="pointer-fine:hidden">Ask me more, or tap another track.</span>
              <span className="hidden pointer-fine:inline">Ask me more, or click another track.</span>
            </p>
          )}
        </div>
      )}

      {thread && (
        // flow-root keeps the answers' margin inside, so the height the page grows by (answerHeight) is the whole of it
        <div data-thread="" className="flow-root min-[1100px]:hidden">
          {thread}
        </div>
      )}

      <form onSubmit={submit} className="mt-2.5 flex items-stretch bg-pw-raised-2 min-[1100px]:mt-3.5">
        <label htmlFor="ask-input" className="sr-only">
          Ask the race engineer
        </label>
        {/* The field is two lines tall whatever it offers (a race's question wraps), so the box never changes height
            under a moving lens; the mirror behind it shows what's offered while the field is empty, fading in when the
            offer changes to something new (not the page's own offer coming in: `own` keeps its line). One line is
            moved down half a line, onto the field's middle (`data-lines`). On a phone a race's question is offered in
            short, two lines at 360px for every race on the calendar; as a last resort the mirror has no bottom padding,
            so an offer needing a third line is cut at its second line's foot, where the clamp's ellipsis ends it, not
            seen half under the field's edge. Both wrap pretty, so a question that needs a second line never leaves its
            last word alone there (critic 5's #16) */}
        <div ref={field} className="group/field relative grid min-w-0 flex-1 [&>*]:col-start-1 [&>*]:row-start-1">
          <span
            key={value ? "" : own ? "own" : placeholder}
            aria-hidden="true"
            className={cn(
              "pointer-events-none line-clamp-2 h-[calc(2lh+15px)] px-4 pt-[calc(15px+0.5lh)] text-[17px] leading-[1.4] text-pretty break-words whitespace-pre-wrap group-data-[lines=2]/field:pt-[15px] md:text-[19px]",
              value ? "invisible" : "animate-ask-offer text-pw-placeholder",
            )}
          >
            <span ref={shown} data-field-text="">
              {value ? (
                value
              ) : short === placeholder ? (
                placeholder
              ) : (
                // On a phone a race's question in short (critic 4, L5: race week's took three lines at 360px); the field's
                // placeholder, an empty Ask and a tap's fill keep it whole. Switched by display, so markLines counts only
                // the copy that shows
                <>
                  <span className="max-[760px]:hidden">{placeholder}</span>
                  <span className="hidden max-[760px]:inline">{short}</span>
                </>
              )}
            </span>{" "}
          </span>
          {filled > 0 &&
            // A click on a track put its question here, whole: it types in line by line, a cover in the field's colour
            // over each line (one line tall in the field's own type) drawn off its words left to right in steps, the
            // second once the first is done (a cover, not a clip, so the focus ring stays whole). Before the sweep, so
            // the sweep's red line runs over them (neither under reduced motion)
            [0, 1].map((n) => (
              <span
                key={`type-${filled}-${n}`}
                aria-hidden="true"
                data-ask-type=""
                className={cn(
                  "pointer-events-none absolute right-0 left-4 h-[1lh] origin-right bg-pw-raised-2 text-[17px] leading-[1.4] motion-reduce:hidden md:text-[19px]",
                  // Over the text's lines wherever they sit: one line on the field's middle, two filling it
                  n
                    ? "top-[calc(15px+1.5lh)] animate-ask-type-next group-data-[lines=2]/field:top-[calc(15px+1lh)]"
                    : "top-[calc(15px+0.5lh)] animate-ask-type group-data-[lines=2]/field:top-[15px]",
                )}
              />
            ))}
          {filled > 0 && (
            // ...and a red line sweeps under the field and fades
            <span
              key={filled}
              aria-hidden="true"
              data-ask-sweep=""
              className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left animate-ask-sweep bg-pw-red motion-reduce:hidden"
            />
          )}
          <textarea
            ref={inputRef}
            id="ask-input"
            name="question"
            rows={1}
            autoComplete="off"
            value={value}
            onChange={(e) => onDraft(e.target.value.replace(/\n/g, " "))}
            onKeyDown={(e) => {
              // Enter asks; the question is one line of thought, so the field never takes a line break
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            maxLength={2000}
            // Enter asks, so a phone's keyboard labels its key Send
            enterKeyHint="send"
            placeholder={placeholder}
            className="h-[calc(2lh+30px)] resize-none overflow-y-auto bg-transparent px-4 pt-[calc(15px+0.5lh)] pb-[15px] text-[17px] leading-[1.4] text-pretty text-pw-strong group-data-[lines=2]/field:pt-[15px] placeholder:text-transparent md:text-[19px]"
          />
        </div>
        <button
          type="submit"
          // Marked busy while an answer comes, not disabled: a disabled button loses its focus (Chrome moves it to the
          // page), so a keyboard user would land at the top. `submit` ignores a second ask while one is under way. As
          // tall as the field, its slant keeps the shell's angle at that height
          aria-disabled={busy}
          className="group flex shrink-0 cursor-pointer font-display text-[20px] font-extrabold tracking-[0.04em] text-pw-on-red [--slant:16px] aria-disabled:cursor-not-allowed md:[--slant:17px]"
        >
          <SlantFace start className="justify-center bg-pw-red pr-[26px] pl-[32px]">
            {/* While the answer comes it stays red and carries the engineer's equalizer over its word, which keeps the
                button's width and name (dark on the dark box, it read as gone: the craft pass, round 3, L5) */}
            <span className={cn("relative", busy && "text-transparent")}>
              {retry ? "Retry" : "Ask"}
              {busy && (
                <WaveformIndicator
                  isAnimating
                  className="absolute top-1/2 left-1/2 h-4 w-[31px] -translate-x-1/2 -translate-y-1/2 text-pw-on-red"
                />
              )}
            </span>
          </SlantFace>
        </button>
      </form>

      {/* On a laptop, while a long answer beside the box reaches down to the page's foot, the box's dark goes down with
          it, so the bottom reads as one slab, with no strip of paper under the box (his pick, round 5: (b2)). Painted
          under the box, not part of it: the box keeps its height, so the map and the lens never move */}
      <span
        aria-hidden="true"
        data-box-foot=""
        className="absolute inset-x-0 top-full hidden h-(--band-foot) bg-map-ink min-[1100px]:group-has-[[data-answer-surface][data-tall]]/band:block"
      />

      {filled > 0 && (
        // ...and the box's edge flashes red at the instant the lens's ring does, the same flash, so the click reads as
        // handing its question over (the craft pass, round 3, B2). Last, so it's drawn over the field (keyed: each
        // click plays it again; none under reduced motion). While the box's dark is painted down to the page's foot, the
        // flash takes that in too: stopping at the box, its red edge would cross the slab
        <span
          key={`edge-${filled}`}
          aria-hidden="true"
          data-ask-flash=""
          className="pointer-events-none absolute inset-0 animate-ring-flash border-2 border-pw-red motion-reduce:hidden min-[1100px]:group-has-[[data-answer-surface][data-tall]]/band:bottom-[calc(-1*var(--band-foot))]"
        />
      )}
    </div>
  );
}
