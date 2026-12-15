"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { DataLinkDown } from "@/components/data-link-down";
import { ScannerLine } from "@/components/ui/scanner-line";
import { stripMarkdown } from "@/lib/format";
import { useChat } from "@/lib/hooks/use-chat";
import { useRaceCalendar, useRaceDetail } from "@/lib/hooks/use-races";
import type { Briefing, PodiumPicture } from "@/lib/schemas/briefing";
import {
  askPlaceholder,
  lastExchange,
  mapState,
  mapTracks,
  mapWords,
  namedTracks,
  parkedIndex,
  raceNamer,
  trackQuestion,
  withRaceWinner,
} from "@/lib/season-map";
import { Answer } from "./answer";
import { AskBox, answerHeight } from "./ask-box";
import { SeasonMap } from "./season-map";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";
// No podium outside after a race: one array, so the lens's measured labels aren't drawn again on every render
const NO_PODIUM: PodiumPicture["podium"] = [];

/** Loading words in the map's light look. */
export function MapLoading({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-4 py-32">
      <ScannerLine className="w-full max-w-md" via="via-pw-red" />
      <p className="font-display text-[14px] font-semibold tracking-[0.12em] text-map-soft">{label}</p>
    </div>
  );
}

/**
 * The homepage (DESIGN.md, The homepage): the season's tracks under a night lens, one headline, one line and the
 * engineer's ask box. The briefing picks the point of the year; the season's calendar brings the tracks and winners.
 * The page owns the engineer's thread: on a laptop an answer takes the headline's place (the engineer speaks in the
 * page's own voice and covers no track; the map never moves), under 1100px it opens inside the ask box. The engineer
 * points back: the races an open answer names are lit on the map, and its race names move the lens. The ask box
 * offers the question of the track the reader points at.
 */
export function HomeMap({ briefing, stale = false }: { briefing: Briefing; stale?: boolean }) {
  const state = mapState(briefing, stale);
  // After a race the season is the race's own; the off-season and race week name it
  const detail = useRaceDetail(state.kind === "after" ? state.raceId : 0, state.kind === "after");
  const season = state.kind === "after" ? (detail.data?.season ?? null) : state.season;
  const calendar = useRaceCalendar(season ?? 0, season != null);
  const picture = briefing.picture;
  const tracks = useMemo(() => {
    const all = mapTracks(calendar.data ?? []);
    return picture.kind === "podium"
      ? withRaceWinner(all, picture.raceId, picture.podium.find((s) => s.position === 1))
      : all;
  }, [calendar.data, picture]);
  const parked = parkedIndex(tracks, state);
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
  const { question, answer } = lastExchange(chat.messages);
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

  // A load failed and nothing has arrived. Unlike the error flags, this holds through a retry (a refetch with no data
  // goes back to pending), so the notice stays up and its few automatic retries aren't restarted on every failure
  const detailDown = state.kind === "after" && !detail.data && detail.errorUpdateCount > 0;
  if (!calendar.data && (detailDown || calendar.errorUpdateCount > 0)) {
    return (
      <div className="mx-auto w-full max-w-[1440px] px-4 py-8 md:px-10">
        <DataLinkDown
          onRetry={() => void (detailDown ? detail.refetch() : calendar.refetch())}
          isRetrying={calendar.isFetching || detail.isFetching}
        />
      </div>
    );
  }
  if (!calendar.data || season == null) return <MapLoading label="LOADING THE SEASON" />;
  // A season with no races on file yet, or none with an outline: say so, rather than an empty map
  if (!tracks.length) {
    return (
      <p className="mx-auto w-full max-w-[1440px] px-4 py-16 font-body text-[17px] text-map-soft md:px-10">
        The {season} season&apos;s tracks aren&apos;t on file yet.
      </p>
    );
  }

  const roundsInSeason = Math.max(0, ...calendar.data.map((r) => r.round));
  const text = mapWords({
    state,
    briefing,
    season,
    parked: parked == null ? null : tracks[parked],
    roundsInSeason,
  });
  const podium = picture.kind === "podium" ? picture.podium : NO_PODIUM;
  // A click on a track: its question in the field, focused, not sent
  const fill = (question: string) => {
    setDraft(question);
    setFilled((n) => n + 1);
    input.current?.focus({ preventScroll: true });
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
  // The field offers the question of the track the reader points at; else, with an answer open, it invites a
  // follow-up; before one, it offers a question an empty Ask sends
  const pointedTrack = pointed == null ? null : (tracks[pointed] ?? null);
  const offer = pointedTrack
    ? { text: trackQuestion(pointedTrack), askable: true }
    : open
      ? { text: "Ask a follow-up", askable: false }
      : { text: askPlaceholder(state, parked == null ? null : tracks[parked], briefing.chips), askable: true };
  const thread = (variant: "page" | "box") => (
    <Answer
      messages={chat.messages}
      segments={segments}
      tracks={tracks}
      busy={chat.isLoading}
      error={chat.error}
      onHide={variant === "page" ? hideFromPage : hide}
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
        <SeasonMap
          tracks={tracks}
          state={state}
          parked={parked}
          podium={podium}
          wordsRef={words}
          onAsk={fill}
          lit={lit}
          litNow={!!answer?.isStreaming}
          hold={hold}
          onPoint={setPointed}
        />
      </div>
      <div
        ref={words}
        // The ask box takes up to 540px beside the headline, less on a narrow laptop so the headline keeps two lines
        className="contents min-[760px]:pointer-events-none min-[760px]:absolute min-[760px]:inset-x-0 min-[760px]:bottom-0 min-[760px]:z-[3] min-[760px]:grid min-[760px]:grid-cols-1 min-[1100px]:grid-cols-[minmax(0,1fr)_clamp(440px,calc(100vw_-_740px),540px)] min-[760px]:items-end min-[760px]:gap-x-12 min-[760px]:gap-y-6 min-[760px]:px-10 min-[760px]:pb-[clamp(20px,3vw,40px)] min-[760px]:[&>*]:pointer-events-auto"
      >
        <div className="relative z-[3] order-1 px-4 pt-5 pb-1 min-[760px]:p-0">
          {/* On a laptop an open answer takes the headline's place: the headline keeps its room (unseen), so the map
              never moves, and the answer fills it */}
          <div className={open ? "min-[1100px]:invisible" : undefined}>
            <h1 className="flex min-h-[1.68em] items-end font-display text-[50px] leading-[0.84] font-extrabold tracking-[-0.015em] text-balance text-map-ink [paint-order:stroke_fill] [-webkit-text-stroke:14px_var(--color-map-chalk)] min-[760px]:text-[clamp(52px,7vw,108px)]">
              {text.headline}
            </h1>
            <p className="mt-3.5 text-[15px] font-medium text-map-soft [paint-order:stroke_fill] [-webkit-text-stroke:6px_var(--color-map-chalk)] min-[760px]:text-[17px]">
              <span className="min-[760px]:hidden">{text.phoneLine}</span>
              <span className="hidden min-[760px]:inline">{text.line}</span>
            </p>
          </div>
          {open && (
            <div
              className="absolute inset-0 hidden min-[1100px]:block"
              onKeyDown={(e) => {
                if (e.key === "Escape") hideFromPage();
              }}
            >
              {thread("page")}
            </div>
          )}
        </div>
        <div ref={watchAsk} className="sticky bottom-0 z-[4] order-3 min-[760px]:static">
          <AskBox
            draft={draft}
            onDraft={setDraft}
            placeholder={offer.text}
            askable={offer.askable}
            onAsk={ask}
            busy={chat.isLoading}
            failed={chat.error && question ? question.content : null}
            thread={open ? thread("box") : null}
            onHide={hide}
            inputRef={input}
            filled={filled}
          />
        </div>
      </div>
    </div>
  );
}
