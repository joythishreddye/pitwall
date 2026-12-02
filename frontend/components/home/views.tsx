"use client";

import type { ReactNode } from "react";
import { useRaceCalendar, useRaceDetail } from "@/lib/hooks/use-races";
import { useStandings } from "@/lib/hooks/use-standings";
import {
  decidedChampion,
  lineByTag,
  nextRace,
  offSeasonChampion,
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
import { ConstructorsTable, DriversTable, driverRow, TablePending, type DriverRow } from "./championships";
import { AfterRaceHero, OffSeasonHero, RaceWeekHero } from "./heroes";
import { NextRacePanel, NextSeasonPanel, TitleFightPanel, Weekend } from "./race-panels";
import { TeamRadio } from "./team-radio";

// The homepage's three views (DESIGN.md, The homepage): the hero, then TEAM RADIO beside the championships and the
// next race. The briefing picks the view; each view asks only for what its panels show.

/**
 * TEAM RADIO on the left (7 parts), the panels on the right (5); stacked in the same order below about 1080px.
 * `lines` are the ones no hero or panel tells (radioLines).
 */
function MainGrid({ briefing, lines, children }: { briefing: Briefing; lines: BriefingLine[]; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-start gap-6 px-4 py-8 md:px-10 md:py-10">
      <div className="min-w-0 flex-[7_1_560px]">
        <TeamRadio intro={briefing.intro} lines={lines} chips={briefing.chips} />
      </div>
      <div className="flex min-w-0 flex-[5_1_420px] flex-col gap-6">{children}</div>
    </div>
  );
}

/** Every face the briefing brings, so the tables can show a driver's photo where a line names him. */
function briefingFaces(briefing: Briefing): Face[] {
  return briefing.lines.flatMap((l) => l.drivers);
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
  return standings.round === standingsRound(briefing) ? code : null;
}

/** The constructors' champion, by the same rule: a TEAMS line that says the title is won ("have the teams' title"). */
function settledTeamChampion(briefing: Briefing, standings: StandingsResponse): string | null {
  const teams = lineByTag(briefing.lines, "TEAMS");
  const leader = standings.constructor_standings?.[0];
  if (!teams?.teamId || !leader || leader.constructor_ref !== teams.teamId) return null;
  if (!/\b(?:have|won) the teams' title\b/i.test(teams.call)) return null;
  return standings.round === standingsRound(briefing) ? teams.teamId : null;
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
  // The next race from the briefing's own moment, so the page needs no clock of its own to pick it
  const next = calendar.data ? nextRace(calendar.data, Date.parse(briefing.generatedAt)) : null;
  // With no race ahead, the next-season panel tells the NEXT SEASON line
  const nextSeason = !next && (!!calendar.data || calendar.isError);

  return (
    <>
      <AfterRaceHero briefing={briefing} picture={picture} detail={detail.data} standings={standings.data} />
      <MainGrid briefing={briefing} lines={radioLines(briefing.lines, nextSeason ? ["NEXT SEASON"] : [])}>
        {season != null ? (
          <DriversPanel briefing={briefing} standings={standings.data} season={season} failed={standings.isError} />
        ) : (
          <TablePending title="DRIVERS' CHAMPIONSHIP" titleId="drivers-heading" failed={detail.isError} />
        )}
        {next && calendar.data ? (
          <NextRacePanel race={next} total={calendar.data.length} />
        ) : nextSeason ? (
          <NextSeasonPanel line={lineByTag(briefing.lines, "NEXT SEASON")} />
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
  // Before round 1 the table is last season's final one
  const season = round?.round === 1 ? year - 1 : year;
  const standings = useStandings(season, undefined, Number.isFinite(season));
  const data = standings.data;
  const of = round?.of ?? null;

  return (
    <>
      <RaceWeekHero briefing={briefing} picture={picture} stale={stale} />
      <Weekend sessions={picture.sessions} stale={stale} />
      {/* The hero and the sessions tell the RACE WEEK line: the race, its round, its circuit and its times */}
      <MainGrid briefing={briefing} lines={radioLines(briefing.lines, ["RACE WEEK"])}>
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

/** The final table from the briefing's own title fight: no other call, so the view stands on the briefing alone. */
function finalRows(briefing: Briefing, picture: TitleFightPicture): DriverRow[] {
  const faces = briefingFaces(briefing);
  return picture.drivers.map((d, i) => {
    const code = d.code ?? d.surname.slice(0, 3).toUpperCase();
    return {
      position: i + 1,
      code,
      name: d.name || d.surname,
      teamRef: d.constructorRef,
      points: d.points.at(-1) ?? 0,
      face: faces.find((f) => f.code === code) ?? null,
    };
  });
}

export function OffSeasonView({ briefing, picture }: { briefing: Briefing; picture: TitleFightPicture }) {
  const r = roundOf(briefing.meta);
  const complete = !!r && r.round === r.of && picture.afterRound === r.of;
  // One rule for the hero and the table's badge (lib/home.ts)
  const champion = offSeasonChampion(briefing, picture);
  const rows = finalRows(briefing, picture);
  // The champion's hero tells his line, the next-season panel the NEXT SEASON line
  const lines = radioLines(briefing.lines, [champion?.line?.tag, "NEXT SEASON"]);
  return (
    <>
      <OffSeasonHero briefing={briefing} picture={picture} champion={champion} />
      <MainGrid briefing={briefing} lines={lines}>
        {rows.length > 0 && (
          <DriversTable
            rows={rows}
            title={complete ? "FINAL STANDINGS" : "DRIVERS' CHAMPIONSHIP"}
            subtitle={`${picture.season} · AFTER ROUND ${picture.afterRound}${r ? ` OF ${r.of}` : ""}`}
            champion={champion?.code ?? null}
          />
        )}
        <TitleFightPanel picture={picture} />
        {/* DESIGN.md call 6: the next-race panel says when the next season starts, or that its dates aren't in */}
        <NextSeasonPanel line={lineByTag(briefing.lines, "NEXT SEASON")} />
      </MainGrid>
    </>
  );
}
