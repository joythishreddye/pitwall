import { memo } from "react";
import Link from "next/link";
import { CircuitMark } from "@/components/race/circuit-mark";
import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import { getTeamHexColor } from "@/lib/constants/teams";
import { takeOff } from "@/lib/race/glide";
import { startOf, winnerName, type Lines, type SeasonRace } from "@/lib/races/season";
import { cn } from "@/lib/utils";
import { Out, Up } from "./arrows";
import { Car } from "./car";
import { JUMP, JUMP_ICON } from "./jump";

const COLUMNS =
  "grid grid-cols-[5.5%_9%_minmax(0,2.15fr)_minmax(0,1.67fr)_10%_10%_29px] items-center gap-x-[1.1%] max-[1080px]:grid-cols-[6%_8%_minmax(0,2fr)_minmax(0,1.65fr)_10%_11%_22px] max-[1080px]:gap-x-[1%]";
const NAME =
  "block font-display text-[clamp(21px,1.63vw,31px)] leading-[1.06] font-semibold tracking-[-.012em] max-[1080px]:text-[20px] max-[900px]:text-[19px]";
const UNDER =
  "mt-[5px] block text-[clamp(14px,.91vw,17px)] leading-[1.25] font-medium text-map-soft max-[900px]:text-[13px] max-[760px]:mt-1 max-[760px]:leading-[1.2] max-[450px]:text-[12px]";
const NUMBER =
  "min-w-0 font-display text-[clamp(22px,1.6vw,31px)] leading-none font-semibold whitespace-nowrap tabular-nums max-[1080px]:text-[22px] max-[900px]:text-[20px] max-[760px]:row-start-2 max-[760px]:leading-[1.05] max-[450px]:text-[19px] max-[375px]:text-[18px]";
/** Why there's no number, in words */
const NO_NUMBER = "font-body text-[15px] leading-[1.2] font-medium whitespace-normal text-map-soft max-[760px]:text-[13px]";
const LABEL = "mt-[5px] hidden font-body text-[12px] leading-[1.1] font-medium text-map-soft max-[760px]:block";

/** Every race of the season, a row each: where and when, who won, from where and by how much. A row is one link. */
export const SeasonList = memo(function SeasonList({ season, races, lines }: { season: number; races: SeasonRace[]; lines: Lines }) {
  return (
    <section
      id="list"
      aria-labelledby="list-title"
      className="mx-[clamp(16px,3vw,44px)] pt-[58px] max-[760px]:pt-[33px]"
    >
      <div className="mb-9 flex items-center justify-between gap-5 max-[760px]:mb-[22px] max-[375px]:gap-2">
        <h2
          id="list-title"
          className="min-w-0 font-display text-[clamp(52px,5.2vw,98px)] leading-none font-extrabold tracking-[-.035em] max-[760px]:text-[clamp(42px,8.5vw,60px)] max-[375px]:text-[38px]"
        >
          {season} race list
        </h2>
        <a href="#top" className={JUMP}>
          Back to the line
          <Up className={cn(JUMP_ICON, "group-hover:-translate-y-[3px]")} />
        </a>
      </div>
      <div
        aria-hidden="true"
        className={cn(COLUMNS, "border-b-[1.5px] border-map-ink pb-[13px] text-[14px] leading-[1.2] font-medium text-map-soft max-[760px]:hidden")}
      >
        <span>Round</span>
        <span>Date</span>
        <span>Race and place</span>
        <span>Winner and team</span>
        <span>Started</span>
        <span>Won by</span>
      </div>
      <ol className="max-[760px]:border-t-[1.5px] max-[760px]:border-map-ink">
        {races.map((race) => (
          <li key={race.race.id}>
            <RaceRow of={race} lines={lines} />
          </li>
        ))}
      </ol>
    </section>
  );
});

function RaceRow({ of: { race, state, line, day, place }, lines }: { of: SeasonRace; lines: Lines }) {
  const meta = getCircuitMeta(race.circuit.name);
  const { winner } = race;
  const from = startOf(race);
  const start = from && (winner?.grid ? `${from[0].toUpperCase()}${from.slice(1)}` : "Pit lane");
  const margin = marginOf(line, lines);
  const label = [
    `Round ${race.round}. ${race.name}, ${place}, ${day}.`,
    winner ? `Won by ${winnerName(race)}, ${winner.constructor_name}${from ? `, from ${from}` : ""}${line?.margin != null ? `, by ${line.margin.toFixed(3)} seconds` : ""}.` : `${NOT_RUN[state]}.`,
  ].join(" ");
  return (
    <Link
      href={`/races/${race.id}`}
      // Two dozen of them at once: a race's page is fetched when it's asked for
      prefetch={false}
      onClick={(e) => takeOff(race.id, e.currentTarget.querySelector<SVGSVGElement>("[data-track]"), e)}
      aria-label={label}
      className={cn(
        COLUMNS,
        "group relative min-h-[clamp(100px,6.8vw,130px)] border-b border-map-line py-[13px]",
        "max-[760px]:min-h-0 max-[760px]:grid-cols-[58px_minmax(0,1fr)_59px_77px] max-[760px]:grid-rows-[minmax(55px,auto)_minmax(48px,auto)] max-[760px]:gap-x-1.5 max-[760px]:gap-y-3.5 max-[760px]:py-[19px] max-[450px]:grid-cols-[49px_minmax(0,1fr)_48px_70px] max-[450px]:gap-x-[5px] max-[375px]:grid-cols-[45px_minmax(0,1fr)_44px_64px] max-[375px]:gap-x-[3px]",
      )}
    >
      <span className="font-display text-[clamp(31px,2.5vw,48px)] leading-none font-extrabold tracking-[-.025em] tabular-nums max-[760px]:col-start-1 max-[760px]:row-start-1 max-[760px]:self-start max-[760px]:text-[32px]">
        {String(race.round).padStart(2, "0")}
      </span>
      <span className="text-[clamp(15px,1.05vw,20px)] leading-[1.15] font-medium max-[900px]:text-[14px] max-[760px]:col-start-1 max-[760px]:row-start-1 max-[760px]:self-end max-[760px]:text-[13px] max-[760px]:text-map-soft">
        {day}
      </span>
      <span className="flex min-w-0 items-center gap-[clamp(12px,1.35vw,27px)] max-[1080px]:gap-[11px] max-[760px]:col-[2/-1] max-[760px]:row-start-1 max-[760px]:flex-row-reverse max-[760px]:justify-between max-[760px]:gap-2">
        {/* Its room stays even for a circuit with no drawing, so the names keep their line */}
        <span className="w-[clamp(60px,5vw,95px)] flex-none max-[1080px]:w-[51px] max-[900px]:w-[43px] max-[760px]:w-[58px] max-[450px]:w-[51px] max-[375px]:w-[43px]">
          {meta ? <CircuitMark circuit={circuitPaths[meta.key]} className="h-auto max-h-[87px] w-full overflow-visible max-[760px]:max-h-[55px]" /> : null}
        </span>
        <span className="min-w-0 wrap-anywhere">
          <span
            className={cn(NAME, "underline decoration-transparent decoration-1 underline-offset-4 group-hover:decoration-current group-focus-visible:decoration-current max-[760px]:text-[24px] max-[450px]:text-[22px] max-[375px]:text-[21px]")}
          >
            {race.name}
          </span>
          <span className={UNDER}>{place}</span>
        </span>
      </span>
      {winner ? (
        <span className="flex min-w-0 items-center gap-[clamp(12px,1.35vw,27px)] max-[1080px]:gap-[11px] max-[760px]:col-[1/3] max-[760px]:row-start-2 max-[760px]:gap-3 max-[450px]:gap-2 max-[375px]:gap-1.5">
          <Car
            colour={getTeamHexColor(winner.constructor_ref)}
            className="w-[clamp(66px,5.4vw,104px)] flex-none overflow-visible transition-transform duration-300 ease-[cubic-bezier(.2,.75,.3,1)] group-hover:translate-x-[5px] group-focus-visible:translate-x-[5px] max-[1080px]:w-[55px] max-[900px]:w-[47px] max-[760px]:w-[52px] max-[450px]:w-[46px] max-[375px]:w-[42px]"
          />
          <span className="min-w-0 wrap-anywhere">
            <span className={cn(NAME, "max-[760px]:text-[19px] max-[450px]:text-[18px] max-[375px]:text-[17px]")}>{winnerName(race)}</span>
            <span className={UNDER}>{winner.constructor_name}</span>
          </span>
        </span>
      ) : (
        <span className="text-[clamp(16px,1.05vw,20px)] leading-[1.2] font-medium text-map-soft max-[760px]:col-[1/-1] max-[760px]:row-start-2 max-[760px]:text-[15px]">
          {NOT_RUN[state]}
        </span>
      )}
      <span className={cn(NUMBER, "max-[760px]:col-start-3 max-[760px]:whitespace-normal", !winner && "max-[760px]:hidden", winner && !start && NO_NUMBER)}>
        {winner ? (
          <>
            {start ?? "Not recorded"}
            <small className={LABEL}>Started</small>
          </>
        ) : null}
      </span>
      <span className={cn(NUMBER, "max-[760px]:col-start-4 max-[760px]:text-right", !winner && "max-[760px]:hidden", winner && !margin.known && NO_NUMBER)}>
        {winner && margin.text ? (
          <>
            {margin.text}
            <small className={LABEL}>Won by</small>
          </>
        ) : null}
      </span>
      <Out className="size-6 justify-self-end transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-focus-visible:translate-x-0.5 group-focus-visible:-translate-y-0.5 max-[1080px]:size-5 max-[760px]:hidden" />
    </Link>
  );
}

const NOT_RUN = { run: "", ahead: "Not run yet", waiting: "The result isn't in yet" };

/** What the winner won by, from the race's laps, or why it isn't known. */
function marginOf(line: SeasonRace["line"], lines: Lines): { text: string; known: boolean } {
  if (line) return line.margin === null ? { text: "Over a lap", known: false } : { text: `${line.margin.toFixed(3)} s`, known: true };
  return { text: lines === "loading" ? "" : lines === "failed" ? "Didn't load" : "Not in yet", known: false };
}
