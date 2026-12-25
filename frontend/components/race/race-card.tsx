import type { Drawing } from "@/lib/race/flag";
import { startPlace, type Car } from "@/lib/race/laps";
import { linePlaces } from "@/lib/race/cloth";
import { ordinal, type Story } from "@/lib/race/story";
import { flagPicture, LEFT } from "./flag-picture";

export const CARD = { width: 1200, height: 630 };
const FLAG = { top: 78, height: 372 };
const INK = "#15171B";
const SOFT = "#4A5058";

/** A shared race link's picture: the race on its flag, and the page's own headline. Drawn by next/og, so plain styles only. */
export function RaceCard({ name, story, race, colour }: { name: string; story: Story } & Pick<Drawing, "race" | "colour">) {
  const { view } = story;
  const [a, b] = (view.kind === "gap" ? view.drivers : [view.driver]).map((code) => race.by[code]);
  const { picture, start, end, wide } = flagPicture({ race, view, colour: colour(a), width: CARD.width, height: FLAG.height });
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: "#E6E8E8", color: INK, fontFamily: "Barlow", fontWeight: 500 }}>
      <div style={{ display: "flex", position: "absolute", top: 34, left: 44, right: 44, justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <svg width="50" height="50" viewBox="0 0 32 32">
            <polygon points="7,4 32,4 25,28 0,28" fill="#D9001B" />
            <g transform="translate(6.4 6.4) scale(0.8)" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16.247 7.761a6 6 0 0 1 0 8.478M19.075 4.933a10 10 0 0 1 0 14.134M4.925 19.067a10 10 0 0 1 0-14.134M7.753 16.239a6 6 0 0 1 0-8.478" />
              <circle cx="12" cy="12" r="2" />
            </g>
          </svg>
          <span style={{ fontFamily: "Barlow Condensed", fontWeight: 800, fontSize: 42, letterSpacing: "-0.01em" }}>PitWall</span>
        </div>
        <span style={{ fontWeight: 600, fontSize: 32 }}>{name}</span>
      </div>
      <div style={{ display: "flex", position: "absolute", top: FLAG.top, left: 0 }}>{picture}</div>
      {b ? (
        [view.from, view.to].map((lap, i) => <End key={i} right={i === 1} y={FLAG.height / 2} number={String(lap)} caption="Lap" />)
      ) : (
        <End y={start} number={view.from === 0 ? startPlace(a) : linePlaces(a)[view.from]} caption={view.from === 0 ? "Start" : `Lap ${view.from}`} />
      )}
      {b ? null : <End right y={end} number={linePlaces(a)[view.to]} caption={finish(a, view.to, race.ends)} />}
      {b && wide && Math.abs(wide.y) > 44
        ? [a, b].map((car, i) => (
            <span
              key={car.code}
              style={{ position: "absolute", left: wide.x - 150, width: 300, justifyContent: "center", top: FLAG.top + FLAG.height / 2 + (i ? -1 : 1) * wide.y * 0.5 - 19, fontWeight: 600, fontSize: 32, lineHeight: "38px" }}
            >
              {car.last}
            </span>
          ))
        : null}
      <div style={{ display: "flex", flexDirection: "column", position: "absolute", left: 44, right: 44, bottom: 34 }}>
        <span style={{ fontFamily: "Barlow Condensed", fontWeight: 800, fontSize: fit(story.headline, 104, 0.375), lineHeight: "102px", letterSpacing: "-0.02em", whiteSpace: "nowrap" }}>{story.headline}</span>
        <span style={{ marginTop: 8, fontSize: fit(story.line, 28, 0.44), lineHeight: "34px", color: SOFT, whiteSpace: "nowrap" }}>{story.line}</span>
      </div>
    </div>
  );
}

/** The size that keeps a line of words inside the card, from how wide its letters run on average (e2e holds them all). */
const fit = (words: string, most: number, letter: number) => Math.min(most, Math.floor((CARD.width - 88) / (words.length * letter)));

const finish = (car: Car, lap: number, ends: boolean) =>
  ends ? "Finish" : car.out && lap === car.laps ? `Out, lap ${lap}` : lap < car.laps ? `Lap ${lap}` : car.disqualified ? "Disqualified" : "Finish";

/** The place, or the lap, at one end of the flag. A null place is the pit lane. */
function End({ y, right = false, number, caption }: { y: number; right?: boolean; number: number | string | null; caption: string }) {
  const place = typeof number === "number";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: caption === "Lap" ? "column-reverse" : "column",
        position: "absolute",
        top: FLAG.top + y - 46,
        width: LEFT - 40,
        alignItems: right ? "flex-end" : "flex-start",
        ...(right ? { right: 30 } : { left: 30 }),
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", fontFamily: "Barlow Condensed", fontWeight: 800, fontSize: 62, lineHeight: "60px", letterSpacing: "-0.04em" }}>
        <span>{number ?? "Pit"}</span>
        {place ? <span style={{ fontSize: 28, lineHeight: "32px", letterSpacing: "-0.01em" }}>{ordinal(number).slice(String(number).length)}</span> : null}
      </div>
      <span style={{ fontWeight: 600, fontSize: 23, lineHeight: "28px", color: SOFT, whiteSpace: "nowrap" }}>{caption}</span>
    </div>
  );
}
