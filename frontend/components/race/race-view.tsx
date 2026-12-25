"use client";

import { useCallback, useMemo, useState } from "react";
import { endsAnswers, endsStory, type NoLaps } from "@/lib/race/ends";
import type { Drawing } from "@/lib/race/flag";
import { viewOf } from "@/lib/race/picture";
import type { Result } from "@/lib/race/result";
import { answersOf, driveLine, gapLine, storyOf, type View } from "@/lib/race/story";
import type { RaceDetail } from "@/lib/schemas/races";
import { Fold, LOWER } from "./fold";
import { FullResult } from "./full-result";
import { RaceAsk } from "./race-ask";
import { Star } from "./star";
import { useEngineer, type Offer } from "./use-engineer";
import { Words } from "./words";

/** A race with a result: its story on the flag, the engineer, and every car's race under them. */
export function RaceView({
  race,
  result,
  noLaps,
  children,
}: {
  race: RaceDetail;
  result: Result;
  /** Why the race has no laps, when it has none */
  noLaps: NoLaps;
  children?: React.ReactNode;
}) {
  const { race: laps, colours, rows } = result;
  const story = useMemo(() => (laps.ends ? endsStory(laps, noLaps) : storyOf(laps)), [laps, noLaps]);
  const offers = useMemo(() => {
    const answers = laps.ends ? endsAnswers(laps, (car) => /^\d+$/.test(rows[car.finish - 1].place)) : answersOf(laps);
    return answers.map(({ question, answer, view }): Offer => ({ question, own: { answer, view } }));
  }, [laps, rows]);

  const draw = useCallback(
    (view: View, more: Pick<Drawing, "marks" | "play">): Drawing => ({
      race: laps,
      colour: (car) => colours[car.code],
      view,
      ...more,
    }),
    [laps, colours],
  );
  const [drawing, setDrawing] = useState(() => draw(story.view, { marks: story.marks, play: "intro" }));
  const onView = useCallback(
    // The race's own picture stays just as the reader's hand left it when that's what is there already
    (view: View | null) =>
      setDrawing((now) =>
        view ? draw(view, { play: "answer" }) : now.view === story.view ? now : draw(story.view, { marks: story.marks, play: "none" }),
      ),
    [draw, story],
  );
  const onPicture = useCallback(
    // An answer with no picture, or with one this race can't draw, gets the race's own
    (picture: unknown) => onView(viewOf(picture, laps)),
    [laps, onView],
  );
  const { said, hide, box } = useEngineer({ race, offers, onView, onPicture });

  // The lap under the hand, or null at rest
  const [lap, setLap] = useState<number | null>(null);
  const onLap = useCallback((at: number, exploring: boolean) => setLap(exploring ? at : null), []);
  const { view } = drawing;
  const line =
    lap === null || said || laps.ends
      ? story.line
      : view.kind === "gap"
        ? gapLine(laps, laps.by[view.drivers[0]], laps.by[view.drivers[1]], lap)
        : driveLine(laps, laps.by[view.driver], lap);

  return (
    <>
      <Fold race={race} result>
        <Star drawing={drawing} onLap={onLap} />
        <div className={LOWER}>
          <Words name={`${race.season} ${race.name}`} headline={story.headline} line={line} said={said} onHide={hide}>
            {children}
          </Words>
          <RaceAsk {...box} />
        </div>
      </Fold>
      <FullResult result={result} lit={story.view.kind === "gap" ? story.view.drivers[0] : story.view.driver} />
    </>
  );
}
