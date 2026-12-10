"use client";

import type { ReactNode } from "react";
import { useRaceCalendar, useRaceDetail } from "@/lib/hooks/use-races";
import { useStandings } from "@/lib/hooks/use-standings";
import {
  decidedChampion,
  holdsGrandPrix,
  lineByTag,
  nextRace,
  offSeasonChampion,
  racesAfter,
  radioLines,
  roundOf,
  standingsRound,
} from "@/lib/home";
import type {
  Briefing,
  BriefingLine,
  Face,
  PodiumPicture,
  SessionsPicture,
  TitleFightPicture,
} from "@/lib/schemas/briefing";
import type { StandingsResponse } from "@/lib/schemas/standings";
import { cn } from "@/lib/utils";
import { ConstructorsTable, DriversTable, driverRow, TablePending, type DriverRow } from "./championships";
import { AfterRaceHero, OffSeasonHero, RaceWeekHero } from "./heroes";
import { NextRacePanel, NextRacePending, NextSeasonPanel, TitleFightPanel, Weekend } from "./race-panels";
import { TeamRadio } from "./team-radio";

// The homepage's three views (DESIGN.md, The homepage): the hero, then TEAM RADIO beside the championships and the
// next race. The briefing picks the view; each view asks only for what its panels show.

/**
 * From 1100px, two columns that end level: TEAM RADIO's (7 parts), with `above` or `below` it, and the panels' (5),
 * `children`. Each view gives TEAM RADIO's column what balances it (race week's sessions above, the next race or next
 * season below). When the panels' column is the longer, the part beside TEAM RADIO (`below`, else `above`) stretches
 * to its foot; when TEAM RADIO's is, the panels share the extra height (their rows grow). Either way no column
 * leaves a hole. Narrower, one column in the page's own order: `above`, TEAM RADIO, the panels, then `below`, so
 * the championships come before what's next, for a screen reader too. `lines` are the ones no hero or panel tells
 * (radioLines).
 */
function MainGrid({
  briefing,
  lines,
  above,
  below,
  children,
}: {
  briefing: Briefing;
  lines: BriefingLine[];
  above?: ReactNode;
  below?: ReactNode;
  children: ReactNode;
}) {
  // One row per part of TEAM RADIO's column; the part that stretches sits in the 1fr row. TEAM RADIO itself never
  // stretches, since its question box would float above an empty foot
  const rows =
    above && below
      ? "min-[1100px]:grid-rows-[auto_auto_1fr]"
      : below
        ? "min-[1100px]:grid-rows-[auto_1fr]"
        : above
          ? "min-[1100px]:grid-rows-[1fr_auto]"
          : "min-[1100px]:grid-rows-[auto]";
  const part = "flex min-w-0 flex-col min-[1100px]:col-start-1 min-[1100px]:[&>*]:grow";
  return (
    <div
      className={cn(
        "mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 py-8 md:px-10 md:py-10 min-[1100px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]",
        rows,
      )}
    >
      {above ? <div className={part}>{above}</div> : null}
      <div className="flex min-w-0 flex-col min-[1100px]:col-start-1">
        <TeamRadio intro={briefing.intro} lines={lines} chips={briefing.chips} />
      </div>
      <div className="flex min-w-0 flex-col gap-6 min-[1100px]:col-start-2 min-[1100px]:row-span-full min-[1100px]:[&>*]:grow">
        {children}
      </div>
      {below ? <div className={part}>{below}</div> : null}
    </div>
  );
}

/**
 * Every face the briefing brings, so the tables show each row's photo: the table's drivers first, then the lines'
 * (all an older API sends).
 */
function briefingFaces(briefing: Briefing): Face[] {
  return [...(briefing.faces ?? []), ...briefing.lines.flatMap((l) => l.drivers)];
}

/**
 * The drivers' subtitle: "AFTER ROUND 22 OF 23" for this season's table; a table from another season (race week of
 * round 1) says whose it is.
 */
function standingsSubtitle(standings: StandingsResponse, season: number, of: number | null): string {
  if (standings.season !== season) return `${standings.season} FINAL STANDINGS`;
  return of ? `AFTER ROUND ${standings.round} OF ${of}` : `AFTER ROUND ${standings.round}`;
}

/**
 * The champion's badge, only once it's settled: the briefing calls the title decided, the table's leader is that
 * driver, and the table has reached the round the briefing speaks for (never a partial table).
 */
function settledChampion(briefing: Briefing, standings: StandingsResponse): string | null {
  const code = decidedChampion(briefing.lines);
  const leader = standings.driver_standings?.[0];
  if (!code || !leader || leader.driver_code !== code) return null;
  return standings.round === standingsRound(briefing) && holdsGrandPrix(standings) ? code : null;
}

/**
 * The constructors' champion, by the same rule: the briefing names the decided teams' title (its teamsChampion, in
 * every view; from an older API, a TEAMS line that says the title is won, "have the teams' title"), the table's leader
 * is that team, and the table has reached the round the briefing speaks for.
 */
function settledTeamChampion(briefing: Briefing, standings: StandingsResponse): string | null {
  const teams = lineByTag(briefing.lines, "TEAMS");
  const won =
    briefing.teamsChampion ??
    (teams?.teamId && /\b(?:have|won) the teams' title\b/i.test(teams.call) ? teams.teamId : null);
  const leader = standings.constructor_standings?.[0];
  if (!won || !leader || leader.constructor_ref !== won) return null;
  return standings.round === standingsRound(briefing) && holdsGrandPrix(standings) ? won : null;
}

function DriversPanel({
  briefing,
  standings,
  season,
  failed,
}: {
  briefing: Briefing;
  standings: StandingsResponse | undefined;
  season: number;
  failed: boolean;
}) {
  if (!standings?.driver_standings?.length) {
    return <TablePending title="DRIVERS' CHAMPIONSHIP" titleId="drivers-heading" failed={failed || !!standings} />;
  }
  const faces = briefingFaces(briefing);
  const of = roundOf(briefing.eyebrow)?.of ?? roundOf(briefing.meta)?.of ?? null;
  return (
    <DriversTable
      rows={standings.driver_standings.map((d) => driverRow(d, faces))}
      subtitle={standingsSubtitle(standings, season, of)}
      champion={settledChampion(briefing, standings)}
    />
  );
}

// ── After a race ─────────────────────────────────────────────────────────────

export function AfterRaceView({ briefing, picture }: { briefing: Briefing; picture: PodiumPicture }) {
  const detail = useRaceDetail(picture.raceId);
  const season = detail.data?.season ?? null;
  const standings = useStandings(season ?? 0, undefined, season != null);
  const calendar = useRaceCalendar(season ?? 0, season != null);
  // The next race after the one just run, from the briefing's own moment, so the page needs no clock to pick it
  const next = calendar.data
    ? nextRace(racesAfter(calendar.data, picture.raceId), Date.parse(briefing.generatedAt))
    : null;
  const round = roundOf(briefing.eyebrow);
  const finale = !!round && round.round === round.of;
  // After the season's last round the next race is next season's opener, once its calendar is in: the after-race
  // briefing carries no NEXT SEASON line, so the page asks. A season with no races on file answers 404 (seasons.py)
  const lookAhead = finale && season != null && !next && (!!calendar.data || calendar.isError);
  const nextCalendar = useRaceCalendar((season ?? 0) + 1, lookAhead);
  const opener =
    lookAhead && nextCalendar.data ? nextRace(nextCalendar.data, Date.parse(briefing.generatedAt)) : null;
  const ahead =
    next && calendar.data
      ? { race: next, total: calendar.data.length }
      : opener && nextCalendar.data
        ? { race: opener, total: nextCalendar.data.length }
        : null;
  // With no race ahead, the next-season panel tells the NEXT SEASON line. A calendar that didn't load says nothing
  // of what's ahead, so mid-season the next race's place says it didn't load; after the last round it waits for next
  // season's answer
  const nextSeason = !ahead && (lookAhead ? nextCalendar.isError || !!nextCalendar.data : !!calendar.data);

  const data = standings.data;
  return (
    <>
      <AfterRaceHero briefing={briefing} picture={picture} detail={detail.data} standings={data} />
      <MainGrid
        briefing={briefing}
        lines={radioLines(briefing.lines, nextSeason ? ["NEXT SEASON"] : [])}
        below={
          ahead ? (
            <NextRacePanel race={ahead.race} total={ahead.total} />
          ) : nextSeason ? (
            <NextSeasonPanel line={lineByTag(briefing.lines, "NEXT SEASON")} />
          ) : (
            <NextRacePending failed={detail.isError || calendar.isError} />
          )
        }
      >
        {season != null ? (
          <DriversPanel briefing={briefing} standings={data} season={season} failed={standings.isError} />
        ) : (
          <TablePending title="DRIVERS' CHAMPIONSHIP" titleId="drivers-heading" failed={detail.isError} />
        )}
        {/* Both championships after the race, as in race week: the same standings answer holds them */}
        {season != null && data?.constructor_standings?.length ? (
          <ConstructorsTable
            rows={data.constructor_standings}
            subtitle={standingsSubtitle(data, season, roundOf(briefing.eyebrow)?.of ?? null)}
            champion={settledTeamChampion(briefing, data)}
          />
        ) : null}
      </MainGrid>
    </>
  );
}

// ── Race week ────────────────────────────────────────────────────────────────

export function RaceWeekView({
  briefing,
  picture,
  stale,
}: {
  briefing: Briefing;
  picture: SessionsPicture;
  stale: boolean;
}) {
  const round = roundOf(briefing.eyebrow);
  const year = Number(picture.raceStart.slice(0, 4));
  // The table the engineer speaks of: last season's final one while he names its champion as reigning (lines.py does
  // that only before the season has a table), then this season's, once the opener's sprint is in
  const reigning = /\breigning champion\b/i.test(lineByTag(briefing.lines, "TITLE")?.call ?? "");
  const season = reigning ? year - 1 : year;
  const standings = useStandings(season, undefined, Number.isFinite(season));
  const data = standings.data;
  const of = round?.of ?? null;

  return (
    <>
      <RaceWeekHero briefing={briefing} picture={picture} stale={stale} />
      {/* The hero and the sessions tell the RACE WEEK line: the race, its round, its circuit and its times */}
      <MainGrid
        briefing={briefing}
        lines={radioLines(briefing.lines, ["RACE WEEK"])}
        above={<Weekend sessions={picture.sessions} stale={stale} />}
      >
        <DriversPanel briefing={briefing} standings={data} season={year} failed={standings.isError} />
        {data?.constructor_standings?.length ? (
          <ConstructorsTable
            rows={data.constructor_standings}
            subtitle={standingsSubtitle(data, year, of)}
            champion={settledTeamChampion(briefing, data)}
          />
        ) : null}
      </MainGrid>
    </>
  );
}

// ── The off-season ───────────────────────────────────────────────────────────

/** The table from the season's standings, when they're that season's and hold drivers; null otherwise. */
function standingsRows(
  briefing: Briefing,
  standings: StandingsResponse | undefined,
  season: number,
): { rows: DriverRow[]; afterRound: number; holdsGrandPrix: boolean } | null {
  if (!standings?.driver_standings?.length || standings.season !== season) return null;
  const faces = briefingFaces(briefing);
  return {
    rows: standings.driver_standings.map((d) => driverRow(d, faces)),
    afterRound: standings.round,
    holdsGrandPrix: holdsGrandPrix(standings),
  };
}

/** The final table from the briefing's own title fight: no other call, so the view stands on the briefing alone. */
function finalRows(briefing: Briefing, picture: TitleFightPicture): DriverRow[] {
  const faces = briefingFaces(briefing);
  return picture.drivers.map((d, i) => {
    const code = d.code ?? d.surname.slice(0, 3).toUpperCase();
    return {
      position: i + 1,
      code,
      name: d.name || d.surname,
      surname: d.surname,
      teamRef: d.constructorRef,
      points: d.points.at(-1) ?? 0,
      face: faces.find((f) => f.code === code) ?? null,
    };
  });
}

export function OffSeasonView({ briefing, picture }: { briefing: Briefing; picture: TitleFightPicture }) {
  const r = roundOf(briefing.meta);
  // A title fight with no drivers (its chart didn't match the table) leaves the final table to the standings
  const fightless = picture.drivers.length === 0;
  const standings = useStandings(picture.season, undefined, fightless);
  const table = fightless ? standingsRows(briefing, standings.data, picture.season) : null;
  const rows = table?.rows ?? finalRows(briefing, picture);
  const afterRound = table ? table.afterRound : picture.afterRound;
  // The title fight's totals are checked against the standings (page.py); a table stored after the finale's sprint
  // isn't final yet
  const complete = !!r && r.round === r.of && afterRound === r.of && (table?.holdsGrandPrix ?? true);
  // One rule for the hero and the table's badge (lib/home.ts)
  const champion = complete ? offSeasonChampion(briefing, { afterRound, drivers: rows }) : null;
  // The champion's hero tells his line, the next-season panel the NEXT SEASON line
  const lines = radioLines(briefing.lines, [champion?.line?.tag, "NEXT SEASON"]);
  return (
    <>
      <OffSeasonHero
        briefing={briefing}
        season={picture.season}
        rows={rows}
        champion={champion}
        tally={champion ? picture.drivers.find((d) => d.code === champion.code) : undefined}
      />
      <MainGrid
        briefing={briefing}
        lines={lines}
        // DESIGN.md call 6: the next-race panel says when the next season starts, or that its dates aren't in
        below={<NextSeasonPanel line={lineByTag(briefing.lines, "NEXT SEASON")} />}
      >
        {rows.length > 0 ? (
          <DriversTable
            rows={rows}
            title={complete ? "FINAL STANDINGS" : "DRIVERS' CHAMPIONSHIP"}
            subtitle={`${picture.season} · AFTER ROUND ${afterRound}${r ? ` OF ${r.of}` : ""}`}
            champion={champion?.code ?? null}
          />
        ) : fightless ? (
          <TablePending
            title="DRIVERS' CHAMPIONSHIP"
            titleId="drivers-heading"
            failed={standings.isError || !!standings.data}
          />
        ) : null}
        <TitleFightPanel picture={picture} />
      </MainGrid>
    </>
  );
}
