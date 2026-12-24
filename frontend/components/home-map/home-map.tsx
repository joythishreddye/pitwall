"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataLinkDown } from "@/components/data-link-down";
import { ScannerLine } from "@/components/ui/scanner-line";
import { useChat } from "@/lib/hooks/use-chat";
import { useRaceCalendar, useRaceDetail } from "@/lib/hooks/use-races";
import { useSavedAnswer } from "@/lib/hooks/use-saved-answer";
import { type RaceAnswers, savedAnswer } from "@/lib/race-answers";
import type { Briefing, PodiumPicture } from "@/lib/schemas/briefing";
import {
  ASK_ANYTHING,
  askPlaceholder,
  hasTails,
  lastExchange,
  mapState,
  mapTracks,
  mapWords,
  parkedIndex,
  withRaceWinner,
} from "@/lib/season-map";
import { Answer } from "./answer";
import { AskBox } from "./ask-box";
import { SeasonMap } from "./season-map";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";
// No podium outside after a race: one array, so the lens's labels don't render again with the page
const NO_PODIUM: PodiumPicture["podium"] = [];

// Both over the map, each with an edge in the page's own colour, so no track line runs through the words. The
// headline's lines are set so tight that one line's edge would cut the letters over it, so its edge is a copy drawn
// behind it (from an attribute, so the page still has one headline)
const HEADLINE =
  "flex items-end font-display text-[50px] font-extrabold tracking-[-0.015em] text-balance min-[760px]:text-[clamp(52px,7vw,108px)]";
// On a phone it keeps two lines' room, so the season under it stays put when the words come; on a laptop it takes what
// it needs and the map takes the rest
const LINES = "min-h-[1.68em] leading-[0.84] min-[760px]:min-h-0";
// The same last line, with its lines a little further apart: the tails in "Verstappen" clear the capitals under them
const LINES_WITH_TAILS = "-mb-[0.055em] min-h-[1.735em] leading-[0.95] min-[760px]:min-h-0";
const HEADLINE_EDGE =
  "text-map-chalk [-webkit-text-stroke:14px_var(--color-map-chalk)] before:content-[attr(data-headline-edge)]";
const HINT =
  "mt-3.5 text-[15px] font-medium text-map-soft [-webkit-text-stroke:6px_var(--color-map-chalk)] [paint-order:stroke_fill] min-[760px]:text-[17px]";

/** A load that failed with nothing to show yet, and its retry. */
export interface MapDown {
  retry: () => void;
  retrying: boolean;
}

/**
 * The homepage (DESIGN.md, The homepage): the season's tracks across the whole page under a night lens, with one
 * headline and its line at the bottom left and the engineer's ask box at the bottom right. The briefing picks the point
 * of the year; the season's calendar brings the tracks and their winners. Until both are in, or when one fails (`down`
 * for the briefing), the headline's room and the ask box keep their places and the map's says what's happening. A click
 * on a track asks its question: the engineer's saved answer opens at once, and a race with none waits in the box to be
 * sent.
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
  const state = useMemo(() => (briefing ? mapState(briefing, stale) : null), [briefing, stale]);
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
  // The season is in; one with no races on file yet, or none with an outline, says so rather than an empty map
  const ready = !notice && !!briefing && !!state && !!calendar.data && season != null;
  const mapped = ready && tracks.length > 0;
  const words =
    mapped && briefing && state && season != null
      ? mapWords({ state, briefing, season, rounds: calendar.data?.length ?? 0, tracks, parked: parkedTrack })
      : null;

  // The off-season's own words never put a tail over a capital, however they wrap
  const lines = words && state?.kind !== "off" && hasTails(words.headline) ? LINES_WITH_TAILS : LINES;

  const head = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const chat = useChat({ storageKey: STORAGE_KEY });
  const { stop } = chat;
  const { told, said, coming, tell, clear } = useSavedAnswer();
  const [answers, setAnswers] = useState<RaceAnswers | null>(null);
  useEffect(() => {
    // Without them every question goes to the chat
    import("@/lib/constants/race-answers.json").then(
      (file) => setAnswers(file.default as RaceAnswers),
      () => {},
    );
  }, []);
  // The last thing asked and its answer: a saved one, or the chat's
  const live = lastExchange(chat.messages);
  const question = told ? { id: told.id, content: told.question } : live.question;
  const answer = told ? { content: said, isStreaming: coming } : live.answer;
  const error = told ? null : chat.error;
  // What the reader typed, or a track's question put there for them; null while the field is the page's
  const [draft, setDraft] = useState<{ text: string; typed: boolean } | null>(null);
  // Put away by its X, Escape or a click on a track; the next question brings the answer back
  const [hidden, setHidden] = useState(false);
  const open = !!question && !hidden;
  // A clicked track's question or answer is up, so the lens stays on it
  const [picked, setPicked] = useState(false);

  const offer = mapped && state && briefing ? askPlaceholder(state, parkedTrack, briefing.chips) : ASK_ANYTHING;
  // The question an answer is for stands in the field under it, and a failed one until the reader changes it
  const failed = error && question ? question.content : null;
  const standing = question && (open || failed) ? question.content : "";
  const value = draft?.text ?? (standing === offer ? "" : standing);
  const sends = value.trim() || (mapped ? offer : "");

  const ask = () => {
    if (chat.isLoading) return;
    if (!sends) {
      input.current?.focus();
      return;
    }
    setHidden(false);
    setDraft(null);
    setPicked(false);
    const saved = savedAnswer(answers, season, sends);
    if (saved) return tell(sends, saved);
    clear();
    void chat.sendMessage(sends, told ? { after: told } : {});
  };
  const pick = useCallback(
    (text: string, byKey: boolean) => {
      const saved = savedAnswer(answers, season, text);
      if (saved) {
        stop();
        tell(text, saved);
      }
      setDraft(saved ? null : { text, typed: false });
      setHidden(!saved);
      setPicked(true);
      // From the keyboard's list the focus goes on to the box; a click leaves the reader on the map
      if (byKey) input.current?.focus({ preventScroll: true });
    },
    [answers, season, stop, tell],
  );
  const letGo = useCallback(() => setPicked(false), []);
  const hide = () => {
    // The X and the answer go: focus held in them would drop to the page's top, so it stays on the box (not its field,
    // which would open a phone's keyboard)
    const box = input.current?.closest<HTMLElement>("[data-dark]");
    const lost = !!document.activeElement?.closest("[data-thread], [data-hide]");
    setHidden(true);
    setPicked(false);
    if (lost) box?.focus({ preventScroll: true });
  };

  return (
    <div
      data-home-map=""
      // The words and the box take the mouse; the rest of the page is the map's
      className="pointer-events-none flex flex-1 flex-col bg-map-chalk font-body text-map-ink min-[760px]:grid min-[760px]:grid-cols-[minmax(0,1fr)_minmax(0,440px)] min-[760px]:content-end min-[760px]:items-end min-[760px]:gap-x-12 min-[760px]:gap-y-6 min-[760px]:px-[clamp(16px,3vw,44px)] min-[760px]:pb-[clamp(20px,3vw,40px)]"
    >
      <div ref={head} data-words="" className="relative z-3 px-4 pb-1 *:pointer-events-auto *:w-fit min-[760px]:p-0">
        {words ? (
          <>
            <div className="grid *:[grid-area:1/1]">
              <div
                aria-hidden="true"
                data-headline-edge={words.headline}
                className={`${HEADLINE} ${lines} ${HEADLINE_EDGE}`}
              />
              <h1 className={`${HEADLINE} ${lines} text-map-ink`}>{words.headline}</h1>
            </div>
            <p data-hint="" className={`${HINT} max-[759.98px]:hidden`}>
              {words.hint}
            </p>
            <p data-hint="" className={`${HINT} min-[760px]:hidden`}>
              {words.phoneHint}
            </p>
          </>
        ) : (
          // Their room while the season loads, so the box stays where it is when they come
          <div aria-hidden="true">
            <div className={`${HEADLINE} ${LINES}`} />
            <p className={HINT}>
              &nbsp;
              <br className="min-[760px]:hidden" />
            </p>
          </div>
        )}
      </div>

      {mapped && state ? (
        <SeasonMap
          tracks={tracks}
          state={state}
          parked={parked}
          podium={picture?.kind === "podium" ? picture.podium : NO_PODIUM}
          headRef={head}
          threadRef={thread}
          picked={picked}
          onAsk={pick}
          onLetGo={letGo}
        />
      ) : (
        <div
          data-map-wait=""
          // On a phone it fills the screen above the ask box, which then already sits where the season's tracks leave it
          className="pointer-events-auto z-1 flex min-h-[max(46svh,calc(100svh-300px))] flex-none items-center justify-center px-4 py-10 min-[760px]:absolute min-[760px]:inset-x-0 min-[760px]:top-[84px] min-[760px]:bottom-[40%] min-[760px]:min-h-0"
        >
          {notice ? (
            <DataLinkDown onRetry={notice.retry} isRetrying={notice.retrying} />
          ) : ready ? (
            <p className="max-w-xl text-center text-[17px] text-map-soft">
              The {season} season&apos;s tracks aren&apos;t on file yet.
            </p>
          ) : (
            <div className="flex w-full max-w-md animate-map-wait flex-col items-center gap-3">
              <ScannerLine className="w-full" via="via-pw-red" />
              <p className="font-display text-[14px] font-semibold tracking-[0.12em] text-map-soft">
                LOADING THE SEASON
              </p>
            </div>
          )}
        </div>
      )}

      <AskBox
        value={value}
        given={!draft?.typed}
        offer={offer}
        retry={failed != null && sends === failed}
        busy={chat.isLoading}
        open={open}
        inputRef={input}
        onDraft={(text) => setDraft({ text, typed: true })}
        onAsk={ask}
        onHide={hide}
      >
        <Answer
          asked={question?.id ?? null}
          answer={answer}
          open={open}
          busy={told ? coming : chat.isLoading}
          error={error}
          threadRef={thread}
        />
      </AskBox>
    </div>
  );
}
