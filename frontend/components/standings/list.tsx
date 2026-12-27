"use client";

import { memo, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Up } from "@/components/races/arrows";
import { JumpLink } from "@/components/ui/jump-link";
import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import { getTeamHexColor } from "@/lib/constants/teams";
import { formatPoints } from "@/lib/format";
import { fullName, shortTeam, teamName, type Driver, type Race, type Season, type Team, type Weekend } from "@/lib/standings/season";
import { cn } from "@/lib/utils";
import { Helmet, TeamCar } from "./drawings";

const KINDS = ["drivers", "teams"] as const;
type Kind = (typeof KINDS)[number];
const TITLE = { drivers: "Drivers", teams: "Teams" };
const REST = "Points each weekend. A box is a win.";

/** Only where there's room for every weekend (1340px), and only the drivers' once the teams stand beside them (1700px). */
const WEEKEND = "hidden min-[1340px]:table-cell";
const TEAMS_WEEKEND = "hidden min-[1340px]:max-[1700px]:table-cell";
const HEAD =
  "h-[41px] px-[9px] text-right align-middle text-[14px] leading-[1.2] font-medium text-map-soft first:pl-0 last:pr-0 min-[1700px]:h-[66px] min-[1700px]:pb-[9px] min-[1700px]:align-bottom max-[1351px]:px-1.5 max-[760px]:h-9 max-[760px]:px-1 max-[760px]:text-[12px]";
const CELL =
  "border-t border-map-line/75 px-[9px] text-right align-middle text-[17px] leading-[1.1] font-medium first:pl-0 last:pr-0 group-last/row:border-b group-last/row:border-b-map-line min-[1340px]:group-hover/row:bg-map-ink/4 max-[1351px]:px-1.5 max-[760px]:px-1 max-[760px]:text-[14px]";

/** The whole table: every driver and every team, and what each weekend gave them where there's room to say. */
export const FullStandings = memo(function FullStandings({ season, chosen }: { season: Season; chosen: string | null }) {
  // Where the two lists don't fit side by side with every weekend (1340 to 1700px), one shows at a time
  const [kind, setKind] = useState<Kind>("drivers");
  // The weekend a mouse is on, and the one the keys are on: a mouse that goes by leaves them theirs
  const [pointed, setPointed] = useState<number | null>(null);
  const [keyed, setKeyed] = useState<number | null>(null);
  const over = pointed ?? keyed;
  const onKeys = (race: number | null) => {
    setKeyed(race);
    // The last to move has its say
    if (race !== null) setPointed(null);
  };
  const { drivers, teams, races } = season;
  return (
    <section id="list" aria-labelledby="list-title" className="mx-(--edge) scroll-mt-3 border-t border-map-line pt-[38px] pb-[46px] max-[760px]:pt-[26px] max-[760px]:pb-7">
      <div className="mb-7 flex items-center justify-between gap-[18px] max-[760px]:mb-5 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-2">
        <h2 id="list-title" className="font-display text-[clamp(49px,4.3vw,84px)] leading-[.96] font-extrabold tracking-[-.03em] max-[760px]:text-[49px]">
          {season.year} standings
        </h2>
        <div className="flex items-center gap-6 font-display text-[18px] leading-none font-semibold whitespace-nowrap max-[760px]:w-full max-[760px]:gap-[22px] max-[760px]:text-[17px] max-[360px]:gap-3.5">
          {KINDS.map((it) => (
            <JumpLink key={it} href={`#${it}`} className="hidden min-h-11 min-w-11 items-center hover:underline hover:underline-offset-4 max-[1001px]:inline-flex">
              {TITLE[it]}
            </JumpLink>
          ))}
          <JumpLink href="#top" className="group inline-flex min-h-11 items-center justify-center gap-3 max-[760px]:ml-auto max-[760px]:gap-[5px]">
            <span className="group-hover:underline group-hover:underline-offset-4">Back to the car</span>
            <Up className="size-[22px] max-[760px]:size-[19px]" />
          </JumpLink>
        </div>
      </div>
      <div
        onPointerOver={(e) => {
          const cell = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-weekend]") : null;
          setPointed(cell ? Number(cell.dataset.weekend) : null);
        }}
        onPointerLeave={() => setPointed(null)}
        className="grid grid-cols-[minmax(0,1.54fr)_minmax(0,1fr)] items-start gap-[clamp(38px,5vw,100px)] min-[1340px]:grid-cols-[minmax(0,1fr)] min-[1340px]:gap-0 min-[1700px]:grid-cols-[minmax(0,1fr)_384px] min-[1700px]:gap-[62px] max-[1001px]:grid-cols-1 max-[1001px]:gap-[45px]"
      >
        <div role="group" aria-label="Which standings" className="hidden items-end gap-[30px] border-b-2 border-map-ink min-[1340px]:max-[1700px]:flex">
          {KINDS.map((it) => (
            <button
              key={it}
              type="button"
              aria-pressed={kind === it}
              onClick={() => setKind(it)}
              className={cn(
                "relative min-h-[52px] cursor-pointer pb-3 font-display text-[clamp(31px,2.3vw,42px)] leading-none font-extrabold tracking-[-.015em]",
                kind === it ? "after:absolute after:inset-x-0 after:-bottom-0.5 after:h-1.5 after:bg-map-ink" : "text-map-soft/85 hover:text-map-ink",
              )}
            >
              {TITLE[it]}
            </button>
          ))}
          <Key races={races} over={over} className="ml-auto pb-3.5" />
        </div>
        <section id="drivers" aria-labelledby="drivers-title" className={cn("min-w-0 scroll-mt-3", kind !== "drivers" && "min-[1340px]:max-[1700px]:hidden")}>
          <div className="flex items-baseline justify-between gap-6 border-b-2 border-map-ink min-[1340px]:max-[1700px]:hidden">
            <ListTitle id="drivers-title">Drivers</ListTitle>
            <Key races={races} over={over} className="hidden min-[1700px]:block" />
          </div>
          <table className="w-full border-collapse tabular-nums min-[1340px]:table-fixed">
            <Columns races={races} over={over} cell="hidden min-[1340px]:table-column" />
            <thead>
              <tr>
                <th scope="col" className={cn(HEAD, "text-left min-[1340px]:w-[46px]")}>Place</th>
                <th scope="col" className={cn(HEAD, "text-left min-[1340px]:w-[clamp(296px,17.6vw,340px)] min-[1700px]:w-[264px]")}>Driver</th>
                <th scope="col" className={cn(HEAD, "text-left min-[1340px]:hidden max-[760px]:hidden")}>Team</th>
                <WeekendHeads races={races} over={over} onKeys={onKeys} className={WEEKEND} />
                <th scope="col" className={cn(HEAD, "min-[1340px]:w-[58px] min-[1700px]:w-[50px]")}>Wins</th>
                <th scope="col" className={cn(HEAD, "min-[1340px]:w-[clamp(82px,5.4vw,104px)] min-[1700px]:w-[84px]")}>Points</th>
                <th scope="col" className={cn(HEAD, "min-[1340px]:w-[clamp(76px,5vw,96px)] min-[1700px]:w-[74px]")}>Behind</th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((driver) => (
                <DriverRow key={driver.ref} driver={driver} team={teamName(season, driver.team)} most={drivers[0].points} races={races} chosen={driver.ref === chosen} />
              ))}
            </tbody>
          </table>
        </section>
        <section id="teams" aria-labelledby="teams-title" className={cn("min-w-0 scroll-mt-3", kind !== "teams" && "min-[1340px]:max-[1700px]:hidden")}>
          <div className="border-b-2 border-map-ink min-[1340px]:max-[1700px]:hidden">
            <ListTitle id="teams-title">Teams</ListTitle>
          </div>
          <table className="w-full border-collapse tabular-nums min-[1340px]:table-fixed">
            <Columns races={races} over={over} cell="hidden min-[1340px]:max-[1700px]:table-column" />
            <thead>
              <tr>
                <th scope="col" className={cn(HEAD, "text-left min-[1340px]:w-[46px] min-[1700px]:w-9")}>Place</th>
                <th scope="col" className={cn(HEAD, "text-left min-[1340px]:w-[clamp(296px,17.6vw,340px)] min-[1700px]:w-auto")}>Team</th>
                <WeekendHeads races={races} over={over} onKeys={onKeys} className={TEAMS_WEEKEND} />
                <th scope="col" className={cn(HEAD, "min-[1340px]:w-[58px]")}>Wins</th>
                <th scope="col" className={cn(HEAD, "min-[1340px]:w-[clamp(82px,5.4vw,104px)] max-[1340px]:pr-0 max-[760px]:pr-0 min-[1700px]:pr-0")}>Points</th>
                <th scope="col" className={cn(HEAD, "w-[clamp(76px,5vw,96px)]", TEAMS_WEEKEND)}>Behind</th>
              </tr>
            </thead>
            {/* Beside the drivers, the teams' rows share their height, so both lists end together */}
            <tbody style={{ "--row": `${Math.max(92, (drivers.length * 60) / Math.max(1, teams.length))}px` } as React.CSSProperties}>
              {teams.map((team) => (
                <TeamRow key={team.ref} team={team} most={teams[0].points} races={races} />
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </section>
  );
});

const ListTitle = ({ id, children }: { id: string; children: string }) => (
  <h3 id={id} className="pb-[13px] font-display text-[clamp(31px,2.15vw,42px)] leading-none font-extrabold tracking-[-.015em] max-[760px]:pb-2.5 max-[760px]:text-[32px]">
    {children}
  </h3>
);

const toldOf = ({ state, winner }: Race) => {
  // Standings without a winner are a sprint's, whose Grand Prix was never run
  if (state === "in") return winner ? `${winner} won.` : "Its Grand Prix wasn’t run.";
  if (state === "won") return `${winner} won. The points are to come.`;
  return state === "due" ? "Its result is to come." : "Still to come.";
};

/** What the numbers are, or the race under the pointer or the keys in words. */
function Key({ races, over, className }: { races: Race[]; over: number | null; className: string }) {
  const race = over === null ? null : races[over];
  return (
    <p aria-hidden="true" className={cn("text-[16px] leading-[1.2] font-medium text-map-soft tabular-nums", className)}>
      {race ? (
        <>
          <b className="font-semibold text-map-ink">{race.city}</b>, {race.day}. {toldOf(race)}
        </>
      ) : (
        REST
      )}
    </p>
  );
}

/** The table's columns, so the one under the pointer is tinted from top to bottom in one go. */
function Columns({ races, over, cell }: { races: Race[]; over: number | null; cell: string }) {
  return (
    <colgroup>
      <col span={2} />
      {cell.includes("max-") ? null : <col className="min-[1340px]:hidden max-[760px]:hidden" />}
      {races.map(({ round }, k) => (
        <col key={round} className={cn(cell, k === over && "bg-map-ink/6")} />
      ))}
    </colgroup>
  );
}

/** The weekends' numbers and circuits. One stop for the keyboard, whose arrows go from one to the next as a pointer would. */
function WeekendHeads({ races, over, onKeys, className }: { races: Race[]; over: number | null; onKeys: (race: number | null) => void; className: string }) {
  const [at, setAt] = useState(0);
  const stop = Math.min(at, races.length - 1);
  const onKeyDown = (e: React.KeyboardEvent<HTMLTableCellElement>) => {
    const to = { ArrowLeft: stop - 1, ArrowRight: stop + 1, Home: 0, End: races.length - 1 }[e.key];
    if (to === undefined || e.altKey || e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-weekend="${Math.min(races.length - 1, Math.max(0, to))}"]`)?.focus();
  };
  return races.map((race, k) => (
    <th
      key={race.round}
      scope="col"
      data-weekend={k}
      tabIndex={k === stop ? 0 : -1}
      onFocus={(e) => {
        setAt(k);
        if (e.currentTarget.matches(":focus-visible")) onKeys(k);
      }}
      onBlur={() => onKeys(null)}
      onKeyDown={onKeyDown}
      aria-label={`Round ${race.round}, ${race.city}, ${race.day}. ${toldOf(race)}`}
      className={cn(className, "h-[66px] cursor-default pb-[9px] text-center align-bottom text-[13px] leading-none font-medium", k === over ? "text-map-ink" : "text-map-soft")}
    >
      <Outline circuit={race.circuit} on={k === over} />
      {race.round}
    </th>
  ));
}

/** A circuit's outline, filling its little box whatever size it was drawn at. */
function Outline({ circuit, on }: { circuit: string; on: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const key = getCircuitMeta(circuit)?.key;
  useEffect(() => {
    const fit = () => {
      // One that isn't on the screen has no size yet, and some browsers throw when asked for it
      if (!svg.current?.getClientRects().length) return;
      const box = svg.current.querySelector("path")?.getBBox();
      if (box?.width) svg.current.setAttribute("viewBox", [box.x, box.y, box.width, box.height].map((v) => v.toFixed(1)).join(" "));
    };
    fit();
    const seen = new ResizeObserver(fit);
    if (svg.current) seen.observe(svg.current);
    return () => seen.disconnect();
  }, [key]);
  return (
    <svg
      ref={svg}
      viewBox="0 0 500 500"
      fill="none"
      stroke="currentColor"
      strokeWidth={on ? 1.9 : 1.3}
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn("mx-auto mb-1.5 block h-7 w-[min(100%-8px,30px)] overflow-visible", !on && "text-map-soft/75")}
    >
      {key ? <path vectorEffect="non-scaling-stroke" d={circuitPaths[key].d} /> : null}
    </svg>
  );
}

/** What each weekend gave: points, a win in a box in the team's colour, nothing at all for one he had no part in. */
function Weekends({ weekends, races, className }: { weekends: Weekend[]; races: Race[]; className: string }) {
  return races.map(({ round }, k) => {
    const { points, won } = weekends[k] ?? { points: null, won: false };
    const text = points === null ? "" : formatPoints(points);
    return (
      <td key={round} data-weekend={k} className={cn(CELL, className, "relative p-0! text-center text-[clamp(14px,.86vw,17px)] leading-none", points ? "text-map-soft" : "text-map-soft/90")}>
        {won ? (
          <b
            className={cn(
              "slant relative inline-grid h-[27px] w-[calc(100%-3px)] max-w-[42px] place-items-center bg-map-ink font-semibold text-white [--slant:6px] before:slant before:absolute before:inset-y-0 before:left-0 before:w-2.5 before:bg-(--paint)",
              text.length > 3 && "text-[13px] tracking-[-.02em]",
            )}
          >
            {text}
            <span className="sr-only">, won</span>
          </b>
        ) : (
          text
        )}
      </td>
    );
  });
}

const NUMBER = "w-[8%] text-left font-display text-[25px] leading-none font-semibold text-map-soft min-[1340px]:w-auto max-[760px]:w-[7%] max-[760px]:text-[19px]";
const TOTAL = "font-display text-[26px] leading-none font-extrabold max-[760px]:text-[21px]";

const DriverRow = memo(function DriverRow({ driver, team, most, races, chosen }: { driver: Driver; team: string; most: number; races: Race[]; chosen: boolean }) {
  return (
    <tr className="group/row" style={{ "--paint": getTeamHexColor(driver.team) } as React.CSSProperties}>
      <td className={cn(CELL, NUMBER, "h-16 min-[1340px]:h-[60px] max-[760px]:h-[63px]")}>{driver.place}</td>
      <td className={cn(CELL, "text-left max-[760px]:w-[52%]")}>
        <Link
          href={`/drivers/${driver.ref}`}
          // Two dozen of them at once: a driver's page is fetched when it's asked for
          prefetch={false}
          className="group flex min-h-[54px] w-fit max-w-full items-center gap-3.5 font-display text-[clamp(19px,1.22vw,24px)] leading-[1.08] font-semibold max-[1351px]:gap-2 max-[760px]:gap-[7px] max-[760px]:text-[17px]"
        >
          <Helmet className="w-[47px] flex-none overflow-visible max-[1351px]:w-[38px] max-[1001px]:w-[47px] max-[760px]:w-[34px] max-[360px]:hidden" />
          <span>
            <span className={cn("group-hover:underline group-hover:underline-offset-4", chosen && "font-extrabold underline underline-offset-4")}>{fullName(driver)}</span>
            <span className="mt-1 hidden font-body text-[14px] leading-[1.1] font-medium text-map-soft min-[1340px]:block max-[760px]:block max-[760px]:text-[12px] max-[760px]:leading-[1.15]">
              {shortTeam(team)}
            </span>
          </span>
        </Link>
      </td>
      <td className={cn(CELL, "text-left text-[15px] text-map-soft min-[1340px]:hidden max-[1351px]:text-[14px] max-[1001px]:text-[15px] max-[760px]:hidden")}>{shortTeam(team)}</td>
      <Weekends weekends={driver.weekends} races={races} className={WEEKEND} />
      <td className={CELL}>{driver.wins}</td>
      <td className={cn(CELL, TOTAL)}>{formatPoints(driver.points)}</td>
      <td className={cn(CELL, "text-map-soft")}>{formatPoints(most - driver.points)}</td>
    </tr>
  );
});

const TeamRow = memo(function TeamRow({ team, most, races }: { team: Team; most: number; races: Race[] }) {
  const colour = getTeamHexColor(team.ref);
  return (
    <tr className="group/row" style={{ "--paint": colour } as React.CSSProperties}>
      <td className={cn(CELL, NUMBER, "h-(--row) min-[1340px]:max-[1700px]:h-[78px] max-[1001px]:h-[100px] max-[760px]:h-[94px]")}>{team.place}</td>
      <td className={cn(CELL, "w-[64%] text-left min-[1340px]:w-auto")}>
        <div className="flex flex-col items-start gap-1.5 py-2 min-[1340px]:max-[1700px]:flex-row-reverse min-[1340px]:max-[1700px]:items-center min-[1340px]:max-[1700px]:justify-end min-[1340px]:max-[1700px]:gap-4 min-[1340px]:max-[1700px]:py-0 min-[1700px]:gap-2 min-[1700px]:py-0 max-[1001px]:flex-row max-[1001px]:items-center max-[1001px]:justify-between max-[1001px]:gap-[18px] max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-[5px]">
          <strong className="font-display text-[clamp(20px,1.35vw,26px)] leading-none font-semibold min-[1340px]:text-[clamp(20px,1.3vw,25px)] max-[1001px]:flex-1 max-[760px]:text-[20px]">
            {shortTeam(team.name)}
          </strong>
          <TeamCar
            colour={colour}
            className="h-auto w-[min(100%,285px)] overflow-visible min-[1340px]:max-[1700px]:w-[clamp(150px,9.2vw,176px)] min-[1340px]:max-[1700px]:flex-none min-[1700px]:w-[min(100%,236px)] max-[1001px]:w-[min(100%,255px)] max-[760px]:w-[min(100%,188px)]"
          />
        </div>
      </td>
      <Weekends weekends={team.weekends} races={races} className={TEAMS_WEEKEND} />
      <td className={CELL}>{team.wins}</td>
      <td className={cn(CELL, TOTAL, "max-[1340px]:pr-0 max-[760px]:pr-0 min-[1700px]:pr-0")}>{formatPoints(team.points)}</td>
      <td className={cn(CELL, TEAMS_WEEKEND, "text-map-soft")}>{formatPoints(most - team.points)}</td>
    </tr>
  );
});


