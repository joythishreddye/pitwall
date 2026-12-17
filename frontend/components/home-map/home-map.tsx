"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { DataLinkDown } from "@/components/data-link-down";
import { ScannerLine } from "@/components/ui/scanner-line";
import { stripMarkdown } from "@/lib/format";
import { ASK_BOX_ID } from "@/lib/home";
import { useChat } from "@/lib/hooks/use-chat";
import { useRaceCalendar, useRaceDetail } from "@/lib/hooks/use-races";
import type { Briefing, PodiumPicture } from "@/lib/schemas/briefing";
import {
  askOffer,
  askPlaceholder,
  engineerLine,
  headlineLines,
  lastExchange,
  lineKey,
  mapState,
  mapTracks,
  mapWords,
  namedTracks,
  parkedIndex,
  raceNamer,
  withRaceWinner,
} from "@/lib/season-map";
import { Answer } from "./answer";
import { AskBox, answerHeight } from "./ask-box";
import { EngineerLine } from "./engineer-line";
import { SeasonMap } from "./season-map";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";
// No podium outside after a race: one array, so the lens's measured labels aren't drawn again on every render
const NO_PODIUM: PodiumPicture["podium"] = [];
// No wins to light before the engineer's line is in: one array, so the day map isn't drawn again on every render
const NO_WINS: number[] = [];
// What the ask box offers before the season is in (an empty Ask doesn't send it)
const ASK_ANYTHING = "Ask anything about Formula 1";
// The headline and its line (their room is kept while the season loads, so nothing moves when they come). The room is
// two lines plus 0.13em under the last for its descenders (a y hangs 0.129em below its line box at 0.94), so the line
// under it sits 16 to 20px below them. From 1100px a size down (the engineer's line, in the ask box, is the second
// thing read: the craft pass, round 3, S1), a block at the top of its room (its lines split in the markup) and raised
// 0.166em, so its capitals are level with the ask box's top beside it (round 5). At most 8.75em wide: race week's
// longest lines ("United States: checking", "the result is coming in.") measure up to 8.48em, so they keep two lines
// from 1280px, where the room is 8.54em; under it they can take three, still no taller than the box (round 5's
// guidelines review)
const HEADLINE =
  "flex min-h-[2.01em] items-end pb-[0.13em] font-display text-[50px] leading-[0.94] font-extrabold tracking-[-0.015em] text-balance text-map-ink min-[760px]:text-[clamp(52px,7vw,108px)] min-[1100px]:-mt-[0.166em] min-[1100px]:block min-[1100px]:max-w-[8.75em] min-[1100px]:text-[clamp(56px,5.6vw,88px)]";
// From 1100px the headline is as wide as its longer line (its two lines split in the markup, `headlineLines`), so the
// ask box sits 48px from its words. While the season loads, its room holds the off-season headline's longer line ("The
// 2026 season,", 6.23em), so in the off-season the box is where it will stay when the words come (round 5)
const HEADLINE_SHOWN = `${HEADLINE} min-[1100px]:w-fit`;
const HEADLINE_ROOM = `${HEADLINE} min-[1100px]:w-[6.23em]`;
// The engineer's line under the headline (a phone and a tablet), and from 1100px in the ask box at speech size
const LINE = "mt-2.5 text-[15px] font-medium text-pretty text-map-soft min-[760px]:text-[17px] min-[1100px]:hidden";
const BOX_LINE = "mt-1 text-[clamp(21px,1.75vw,30px)] leading-[1.25] font-medium text-pretty text-pw-strong";

/** Loading words in the map's light look. */
function MapLoading({ label }: { label: string }) {
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-3">
      <ScannerLine className="w-full" via="via-pw-red" />
      <p className="font-display text-[14px] font-semibold tracking-[0.12em] text-map-soft">{label}</p>
    </div>
  );
}

/** A load that failed with nothing to show yet, and its retry. */
export interface MapDown {
  retry: () => void;
  retrying: boolean;
}

/**
 * The homepage (DESIGN.md, The homepage): the season's tracks under a night lens, one headline, one line and the
 * engineer's ask box. The briefing picks the point of the year; the season's calendar brings the tracks and winners.
 * Until both are in (or when one fails, `down` for the briefing) the page keeps its frame: the words' room and the ask
 * box, which needs no season data, with the map's place saying what's happening.
 * The line under the headline is the engineer's: the briefing's opening line and an invitation, typed in as the map's
 * drawing ends while the races its driver won light (`EngineerLine`, `engineerLine`).
 * On a laptop the headline and the ask box are one unit, centred in the band under the map.
 * The page owns the engineer's thread: on a laptop an answer covers the band from its left edge to the box, on the
 * box's dark material (one band that answers where you asked and covers no track; the map never moves), under 1100px
 * it opens inside the ask box. The engineer
 * points back: the races an open answer names are lit on the map, and its race names move the lens. The ask box
 * offers the question of the track the reader points at, and its radio chip keys up once as the lens first opens. A
 * click on a track pays off at the lens: its question types into the field, the ring flashes red, and while the
 * question waits there unasked the lens's label says Enter asks it.
 */
export function HomeMap({
  briefing,
  stale = false,
  down = null,
}: {
  briefing: Briefing | null;
  stale?: boolean;
  down?: MapDown | null;
}) {
  const state = briefing ? mapState(briefing, stale) : null;
  // After a race the season is the race's own; the off-season and race week name it
  const after = state?.kind === "after";
  const detail = useRaceDetail(state?.kind === "after" ? state.raceId : 0, after);
  const season = state == null ? null : state.kind === "after" ? (detail.data?.season ?? null) : state.season;
  const calendar = useRaceCalendar(season ?? 0, season != null);
  const picture = briefing?.picture ?? null;
  const tracks = useMemo(() => {
    const all = mapTracks(calendar.data ?? []);
    return picture?.kind === "podium"
      ? withRaceWinner(all, picture.raceId, picture.podium.find((s) => s.position === 1))
      : all;
  }, [calendar.data, picture]);
  const parked = state ? parkedIndex(tracks, state) : null;
  const parkedTrack = parked == null ? null : (tracks[parked] ?? null);
  // The engineer's line under the headline, and the tracks its driver won (they light as it types). On the briefing's
  // lines, not the whole briefing: every refetch stamps a new generatedAt, and a new wins array draws the day map again.
  // Its invitation names the race the lens parks on, as the field's offer does
  const lines = briefing?.lines ?? null;
  const line = useMemo(
    () => (lines ? engineerLine(lines, tracks, parkedTrack) : null),
    [lines, tracks, parkedTrack],
  );
  // Its driver's name in their colour, the map's key (the darker shade on the light page), where that colour reads
  const key = useMemo(() => (line ? lineKey(line.text, line.wins, tracks) : null), [line, tracks]);
  const words = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  // Counts the clicks that filled the field, so its red sweep plays again on each
  const [filled, setFilled] = useState(0);
  const chat = useChat({ storageKey: STORAGE_KEY });
  // Put away by Hide or Escape; the next question brings the answer back
  const [hidden, setHidden] = useState(false);
  // On a tablet the ask box sits under the headline: what an answer adds makes the page taller below it, so the
  // headline and the map stay where they are (his Dec 14 ask: the map never moves when an answer opens)
  const [grow, setGrow] = useState(0);
  const watchAsk = useCallback((el: HTMLDivElement | null) => {
    const box = el?.firstElementChild;
    if (!box) return;
    const ro = new ResizeObserver(() => setGrow(answerHeight(box)));
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  // The races the answer names, matched to their tracks once per calendar
  const namer = useMemo(() => raceNamer(tracks), [tracks]);
  // The latest question and its answer, memoized so React Compiler counts them as fixed: without it, passing the
  // question to the field's offer below reads as a possible change to the answer, and the compiler skips the component
  const { question, answer } = useMemo(() => lastExchange(chat.messages), [chat.messages]);
  const open = !!question && !hidden;
  const said = answer?.content ? stripMarkdown(answer.content) : "";
  const segments = useMemo(() => namer(said), [namer, said]);
  // Lit on the map while the answer is open, in the order it names them (one array per set of races, so the map
  // draws again only when the set changes, not on every streamed word)
  const litKey = open ? namedTracks(segments).join(",") : "";
  const lit = useMemo(() => (litKey ? litKey.split(",").map(Number) : []), [litKey]);
  // The track the reader points at (the mouse resting on it, keyboard focus, a tap, a race name in the answer), and
  // a race name's own pointing, which the map acts on (a new object each time, so the same name again counts)
  const [pointed, setPointed] = useState<number | null>(null);
  const [hold, setHold] = useState<{ track: number | null } | null>(null);
  const point = useCallback((track: number | null) => setHold({ track }), []);
  // The track a click put in the field, and its question: while that question waits there unasked, the lens's label
  // says Enter asks it (typing or asking changes the draft); pointing at another track takes it away (the tour doesn't
  // point)
  const [cue, setCue] = useState<{ track: number; question: string } | null>(null);
  const pointAt = useCallback((track: number | null) => {
    setPointed(track);
    if (track != null) setCue((c) => (c && c.track !== track ? null : c));
  }, []);
  // The lens has opened for the first time: the ask box's radio chip keys up once
  const [keyed, setKeyed] = useState(false);
  const keyUp = useCallback(() => setKeyed(true), []);

  // A load failed and nothing has arrived. Unlike the error flags, this holds through a retry (a refetch with no data
  // goes back to pending), so the notice stays up and its few automatic retries aren't restarted on every failure
  const detailDown = after && !detail.data && detail.errorUpdateCount > 0;
  const notice: MapDown | null =
    down ??
    (!calendar.data && (detailDown || calendar.errorUpdateCount > 0)
      ? {
          retry: () => void (detailDown ? detail.refetch() : calendar.refetch()),
          retrying: calendar.isFetching || detail.isFetching,
        }
      : null);
  // The season is in; a season with no races on file yet, or none with an outline, says so rather than an empty map
  const ready = !notice && !!briefing && !!state && !!calendar.data && season != null;
  const mapped = ready && tracks.length > 0;
  const text =
    mapped && briefing && state && season != null
      ? mapWords({
          state,
          briefing,
          season,
          parked: parkedTrack,
        })
      : null;
  // From 1100px the headline's two lines; under it one text, wrapped pretty
  const split = text ? headlineLines(text.headline) : null;
  const podium = picture?.kind === "podium" ? picture.podium : NO_PODIUM;
  // A click on a track: its question in the field, focused, not sent, and the lens cued on its track
  const fill = (question: string, track: number) => {
    setDraft(question);
    setFilled((n) => n + 1);
    setCue({ track, question });
    input.current?.focus({ preventScroll: true });
  };
  const cued = cue && draft === cue.question && !open ? cue.track : null;
  // A failed question stands in the field until the reader edits it; emptied, it stays gone (Codex review, Dec 16: it
  // came back), so `cleared` holds the failed question the reader emptied
  const [cleared, setCleared] = useState<string | null>(null);
  const failed = chat.error && question && cleared !== question.id ? question.content : null;
  // The answer is in, whole: the box's follow-up line waits for it (not beside one still coming, failed or lost)
  const answered = !!answer?.content && !answer.isStreaming && !chat.error;
  const draftChange = (value: string) => {
    setDraft(value);
    if (failed && !value && question) setCleared(question.id);
  };
  const ask = (question: string) => {
    setHidden(false);
    setDraft("");
    void chat.sendMessage(question);
  };
  // Putting the answer away lets go of a race name it was pointing at
  const hide = () => {
    setHidden(true);
    setHold((h) => (h?.track != null ? { track: null } : h));
  };
  // Hide in the headline's place goes with the answer: the reader carries on from the question field (only there: on a
  // phone a focused field would open the keyboard)
  const hideFromPage = () => {
    hide();
    input.current?.focus({ preventScroll: true });
  };
  // Under 1100px the answer and its Hide sit inside the box, so putting it away would drop focus held in them to the
  // page's top: it stays in the box, on the box itself (not its field, which on a phone opens the keyboard)
  const hideFromBox = () => {
    const box = document.getElementById(ASK_BOX_ID);
    const lost = !!document.activeElement?.closest(`#${ASK_BOX_ID} :is([data-thread], [data-hide])`);
    hide();
    if (lost) box?.focus({ preventScroll: true });
  };
  // The field offers the question of the track the reader points at (not the one just answered: a phone's tap holds
  // its track); else, with an answer open, it invites a follow-up; before one, it offers a question an empty Ask sends
  // (once the season is in: till then, plain words)
  const idle =
    mapped && state && briefing
      ? { text: askPlaceholder(state, parkedTrack, briefing.chips), askable: true }
      : { text: ASK_ANYTHING, askable: false };
  const offer = askOffer(pointed == null ? null : (tracks[pointed] ?? null), open ? (question?.content ?? null) : null, idle);
  const thread = (variant: "page" | "box") => (
    <Answer
      messages={chat.messages}
      segments={segments}
      tracks={tracks}
      busy={chat.isLoading}
      error={chat.error}
      onHide={variant === "page" ? hideFromPage : hideFromBox}
      onPoint={point}
      variant={variant}
    />
  );

  return (
    <div
      className="relative flex flex-col min-[760px]:block min-[760px]:min-h-[calc(max(640px,calc(100svh-var(--pw-header-h)))+var(--answer-grow))] min-[1100px]:min-h-[max(640px,calc(100svh-var(--pw-header-h)))]"
      style={{ "--answer-grow": `${grow}px` } as React.CSSProperties}
    >
      <div className="order-2 min-[760px]:contents">
        {mapped && state ? (
          <SeasonMap
            tracks={tracks}
            state={state}
            parked={parked}
            podium={podium}
            wordsRef={words}
            onAsk={fill}
            lit={lit}
            litNow={!!answer?.isStreaming}
            // Only while the answer is open: put away mid-wait, the rim stops (the guidelines review, round 4)
            waiting={open && !!answer?.isStreaming && !answer.content}
            hold={hold}
            onPoint={pointAt}
            onOpen={keyUp}
            line={line?.text ?? ""}
            wins={line?.wins ?? NO_WINS}
            cue={cued}
            flash={filled}
          />
        ) : (
          // The map's place while the season loads, or when it can't (about the room the map takes above the words)
          <div
            data-map-wait=""
            className="flex min-h-[46svh] items-center justify-center px-4 py-10 min-[760px]:absolute min-[760px]:inset-x-0 min-[760px]:top-0 min-[760px]:bottom-[42%] min-[760px]:min-h-0 min-[760px]:px-10"
          >
            {notice ? (
              <DataLinkDown onRetry={notice.retry} isRetrying={notice.retrying} />
            ) : ready ? (
              <p className="max-w-xl text-center font-body text-[17px] text-map-soft">
                The {season} season&apos;s tracks aren&apos;t on file yet.
              </p>
            ) : (
              <MapLoading label="LOADING THE SEASON" />
            )}
          </div>
        )}
      </div>
      <div
        ref={words}
        data-words=""
        // From 1100px the headline and the ask box are one unit, 48px apart (the middle column), centred between the
        // band's paddings, so the blank paper splits evenly on both sides (the craft pass, round 5: his pick, B
        // centred). The box grows with the window (540px to 780px: round 3, S1), and the headline's cell stretches to
        // its height, so the map runs down to one even band. Its foot (`--band-foot`) is also how far a long answer
        // reaches down past the box, so the two can't drift apart
        className="group/band contents min-[760px]:pointer-events-none min-[760px]:absolute min-[760px]:inset-x-0 min-[760px]:bottom-0 min-[760px]:z-[3] min-[760px]:grid min-[760px]:grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1fr)_auto_48px_clamp(540px,40vw,780px)_minmax(0,1fr)] min-[760px]:items-end min-[760px]:gap-y-6 min-[760px]:px-10 min-[760px]:[--band-foot:clamp(20px,3vw,40px)] min-[760px]:pb-(--band-foot) min-[760px]:[&>*]:pointer-events-auto"
      >
        <div className="relative z-[3] order-1 px-4 pt-5 pb-1 min-[760px]:p-0 min-[1100px]:col-start-2 min-[1100px]:row-start-1 min-[1100px]:flex min-[1100px]:flex-col min-[1100px]:self-stretch">
          {/* On a laptop an open answer takes the headline's place: the headline keeps its room (unseen), so the map
              never moves, and the answer's dark surface covers the band from its left padding to the box */}
          <div className={open ? "min-[1100px]:invisible" : undefined}>
            {text ? (
              // They come up as the map starts to draw
              <div className="animate-map-words">
                <h1 className={HEADLINE_SHOWN}>
                  {/* Under 1100px no box of its own: the h1 is a flex box there, and its text one item, as it always
                      was (the lens and the map measure the words, not a span stretched to the band); the br shows
                      from 1100px, where the h1 is a block */}
                  <span className="contents min-[1100px]:inline">
                    {split?.[0]}
                    {split?.[1] ? (
                      <>
                        {" "}
                        <br className="hidden min-[1100px]:inline" />
                        {split[1]}
                      </>
                    ) : null}
                  </span>
                </h1>
                {line && (
                  <EngineerLine
                    text={line.text}
                    phoneText={line.phoneText}
                    className={LINE}
                    lineKey={key?.dark ? { name: key.name, color: key.dark } : null}
                  />
                )}
              </div>
            ) : (
              <div aria-hidden="true">
                <div className={HEADLINE_ROOM} />
                <p className={LINE}>&nbsp;</p>
              </div>
            )}
          </div>
        </div>
        {open ? (
          // His pick (round 5, (a)): on the box's dark material from the band's left padding to the box, over the
          // blank paper, the headline kept unseen and the 48px between them, so the box reads as widening left to
          // answer where you asked (round 3, S2). The surface is laid over this cell, so the answer's words never size
          // the band; the map's lens keeps clear of it (season-map.tsx, `obstacles`). Over the headline's cell (z-3, and
          // order-1 paints it after a cell with no order), which stays in the grid under it and would take the mouse.
          // As tall as the box; an answer longer than that marks it tall (answer.tsx), and it reaches down through the
          // band's foot to the page's foot, the box's dark going down with it (ask-box.tsx), so the bottom reads as
          // one slab (his pick, round 5: (b2)). Its top stays put (the lens keeps clear of it), and it's laid over the
          // cell, so the band's box never changes (a re-fit would send the lens home)
          <div className="relative z-[4] hidden min-[1100px]:col-start-1 min-[1100px]:col-end-4 min-[1100px]:row-start-1 min-[1100px]:block min-[1100px]:self-stretch">
            <div
              data-dark=""
              data-answer-surface=""
              className="absolute inset-0 bg-map-ink px-5 pt-3 pb-5 font-body text-pw-text data-[tall]:bottom-[calc(-1*var(--band-foot))]"
              onKeyDown={(e) => {
                if (e.key === "Escape") hideFromPage();
              }}
            >
              {thread("page")}
            </div>
          </div>
        ) : null}
        <div
          ref={watchAsk}
          className="sticky bottom-0 z-[4] order-3 min-[760px]:static min-[1100px]:col-start-4 min-[1100px]:row-start-1"
        >
          <AskBox
            draft={draft}
            onDraft={draftChange}
            placeholder={offer.text}
            own={offer.text === idle.text}
            askable={offer.askable}
            onAsk={ask}
            busy={chat.isLoading}
            failed={failed}
            answered={answered}
            thread={open ? thread("box") : null}
            onHide={hideFromBox}
            inputRef={input}
            filled={filled}
            keyed={keyed}
            line={
              text && line ? (
                <EngineerLine
                  text={line.text}
                  phoneText={line.phoneText}
                  className={BOX_LINE}
                  lineKey={key?.color ? { name: key.name, color: key.color } : null}
                  chip={false}
                />
              ) : (
                // Its room while the season loads: two lines, so the box doesn't grow when it comes
                <p aria-hidden="true" className={BOX_LINE}>
                  &nbsp;
                  <br />
                  &nbsp;
                </p>
              )
            }
          />
        </div>
      </div>
    </div>
  );
}
