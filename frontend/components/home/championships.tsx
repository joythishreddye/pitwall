"use client";

import { getTeamHexColor } from "@/lib/constants/teams";
import { formatPoints, pointsBehind } from "@/lib/home";
import type { Face as FaceData } from "@/lib/schemas/briefing";
import type { ConstructorStanding, DriverStanding } from "@/lib/schemas/standings";
import { cn } from "@/lib/utils";
import { Face, Panel, PanelLink } from "./parts";

// The championships (DESIGN.md, The homepage): the top 5, each row a position numeral (the leader's in a filled
// tile), a team bar, the face, the code over the full name, the gap to the leader and the points; a CHAMPION badge
// once it's settled. Stretched to end level with TEAM RADIO's column, a table's rows share the extra height, so it
// never opens a gap above FULL STANDINGS.

export interface DriverRow {
  position: number;
  code: string;
  name: string;
  surname: string;
  teamRef: string | null;
  points: number;
  face: FaceData | null;
}

/** A standings row as the table reads it, with the face the briefing brings for that driver, if any. */
export function driverRow(d: DriverStanding, faces: FaceData[]): DriverRow {
  const code = d.driver_code ?? d.surname.slice(0, 3).toUpperCase();
  return {
    position: d.position,
    code,
    name: `${d.forename} ${d.surname}`,
    surname: d.surname,
    teamRef: d.constructor_ref ?? null,
    points: d.points,
    face: faces.find((f) => f.code === code) ?? null,
  };
}

function Position({ position }: { position: number }) {
  return position === 1 ? (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-pw-strong font-display text-[26px] font-extrabold italic text-pw-ground md:h-[52px] md:w-[52px] md:text-[28px]">
      1
    </span>
  ) : (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center font-display text-[26px] font-extrabold italic text-pw-muted md:w-[52px] md:text-[28px]">
      {position}
    </span>
  );
}

function TeamBar({ teamRef }: { teamRef: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="h-9 w-[5px] shrink-0 bg-pw-rule"
      style={teamRef ? { backgroundColor: getTeamHexColor(teamRef) } : undefined}
    />
  );
}

function ChampionBadge() {
  return (
    <span className="slant inline-flex h-6 shrink-0 items-center bg-pw-title px-2.5 font-display text-[13px] font-bold tracking-[0.1em] text-pw-on-title [--slant:5px]">
      CHAMPION
    </span>
  );
}

export function DriversTable({
  rows,
  subtitle,
  champion,
  title = "DRIVERS' CHAMPIONSHIP",
  link = { href: "/standings", label: "FULL STANDINGS" },
}: {
  rows: DriverRow[];
  subtitle: string | null;
  /** The settled champion's code: his row carries the badge. */
  champion: string | null;
  title?: string;
  link?: { href: string; label: string };
}) {
  const leader = rows[0]?.points ?? 0;
  return (
    <Panel
      title={title}
      subtitle={subtitle}
      titleId="drivers-heading"
      footer={<PanelLink href={link.href}>{link.label}</PanelLink>}
    >
      <ol aria-label="Top 5 drivers" className="flex grow flex-col">
        {rows.slice(0, 5).map((row) => {
          const gap = pointsBehind(row.points, leader);
          return (
            <li
              key={row.code}
              className={cn(
                "flex grow items-center gap-3 border-t border-pw-rule px-4 first:border-t-0 md:gap-4 md:px-6",
                row.position === 1 ? "min-h-[68px] bg-pw-raised" : "min-h-16",
              )}
            >
              <Position position={row.position} />
              <TeamBar teamRef={row.teamRef} />
              <Face
                code={row.code}
                headshotUrl={row.face?.headshotUrl ?? null}
                teamId={row.face?.teamId ?? row.teamRef}
                size={48}
                className="hidden sm:inline-flex"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2.5">
                  <span className="font-display text-[22px] leading-tight font-extrabold text-pw-strong md:text-[24px]">
                    {row.code}
                  </span>
                  {champion === row.code && <ChampionBadge />}
                </span>
                <span className="truncate font-body text-[14px] text-pw-muted md:text-[15px]">{row.name}</span>
              </span>
              {gap && <span className="shrink-0 font-num text-[16px] text-pw-muted md:text-[17px]">{gap}</span>}
              <span className="w-14 shrink-0 text-right font-num text-[24px] font-bold text-pw-strong md:w-16 md:text-[28px]">
                {formatPoints(row.points)}
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

export function ConstructorsTable({
  rows,
  subtitle,
  champion,
}: {
  rows: ConstructorStanding[];
  subtitle: string | null;
  /** The settled champion team's ref. */
  champion: string | null;
}) {
  const leader = rows[0]?.points ?? 0;
  return (
    <Panel
      title="CONSTRUCTORS' CHAMPIONSHIP"
      subtitle={subtitle}
      titleId="constructors-heading"
      footer={<PanelLink href="/standings">FULL STANDINGS</PanelLink>}
    >
      <ol aria-label="Top 5 teams" className="flex grow flex-col">
        {rows.slice(0, 5).map((row) => {
          const gap = pointsBehind(row.points, leader);
          return (
            <li
              key={row.constructor_ref}
              className={cn(
                "flex grow items-center gap-3 border-t border-pw-rule px-4 first:border-t-0 md:gap-4 md:px-6",
                row.position === 1 ? "min-h-[68px] bg-pw-raised" : "min-h-16",
              )}
            >
              <Position position={row.position} />
              <TeamBar teamRef={row.constructor_ref} />
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <span className="truncate font-display text-[20px] leading-tight font-extrabold italic text-pw-strong md:text-[22px]">
                  {row.name.toUpperCase()}
                </span>
                {champion === row.constructor_ref && <ChampionBadge />}
              </span>
              {gap && <span className="shrink-0 font-num text-[16px] text-pw-muted md:text-[17px]">{gap}</span>}
              <span className="w-14 shrink-0 text-right font-num text-[24px] font-bold text-pw-strong md:w-16 md:text-[28px]">
                {formatPoints(row.points)}
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** A table that hasn't loaded, or failed: it says why, and what's coming (DESIGN.md, Empty states). */
export function TablePending({ title, titleId, failed }: { title: string; titleId: string; failed: boolean }) {
  return (
    <Panel title={title} titleId={titleId}>
      <p className="px-4 py-6 font-body text-[15px] text-pw-muted md:px-6">
        {failed
          ? "The standings didn't load. They come back on the next refresh, or on the Standings page."
          : "Loading the standings…"}
      </p>
    </Panel>
  );
}
