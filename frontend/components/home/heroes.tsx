"use client";

import { DrawPath } from "@/components/ui/draw-path";
import { circuitPaths, getCircuitMeta } from "@/lib/constants/circuits";
import { getTeamDarkHexColor, getTeamHexColor, teamColorAsText } from "@/lib/constants/teams";
import { formatGap, formatRaceTime } from "@/lib/format";
import {
  afterRaceMeta,
  afterRaceStandfirst,
  championStandfirst,
  championStats,
  holdsGrandPrix,
  raceWeekName,
  roundOf,
  splitStartText,
  splitWinTitle,
  standingsRound,
  weekendSpan,
} from "@/lib/home";
import type {
  Briefing,
  BriefingLine,
  PodiumPicture,
  SessionsPicture,
  TitleFightDriver,
} from "@/lib/schemas/briefing";
import type { RaceDetail } from "@/lib/schemas/races";
import type { StandingsResponse } from "@/lib/schemas/standings";
import { cn } from "@/lib/utils";
import type { DriverRow } from "./championships";
import { HeroFrame } from "./hero-frame";
import { caps, CountdownBoxes, Face, HeroButton, Tag } from "./parts";

const HEADING = "hero-heading";

/** F1's 2col photo (206px) for the big sizes, where the 1col one (93px) blurs. */
function bigPhoto(url: string | null | undefined): string | null {
  return url ? url.replace("/1col/", "/2col/") : null;
}

/** The subline's colour: the team's where it may be text at hero size (DESIGN.md), else white. */
function sublineColor(teamId: string | null | undefined): string | undefined {
  return teamId && teamColorAsText(teamId, true) ? getTeamHexColor(teamId) : undefined;
}

function Meta({ children }: { children: string }) {
  return (
    <p className="mt-5 font-display text-[15px] font-semibold tracking-[0.09em] text-pw-meta md:text-[17px]">
      {caps(children)}
    </p>
  );
}

/** The name at hero size and its subline in the story's colour, in capitals. */
function HeroTitle({ name, sub, subColor, subClass }: { name: string; sub: string | null; subColor?: string; subClass?: string }) {
  return (
    <h1 id={HEADING} className="mt-3 flex flex-col font-display font-extrabold italic leading-[0.86]">
      <span className="text-[58px] text-pw-strong md:text-[clamp(72px,10.8vw,156px)]">{caps(name)}</span>
      {/* A space between the two lines, so the heading reads "ANTONELLI WINS IN LUSAIL" */}
      {sub && " "}
      {sub && (
        <span
          className={cn("mt-1 text-[38px] md:text-[clamp(40px,5.6vw,80px)]", !subColor && "text-pw-strong", subClass)}
          style={subColor ? { color: subColor } : undefined}
        >
          {caps(sub)}
        </span>
      )}
    </h1>
  );
}

function Standfirst({ children }: { children: string }) {
  return (
    <p className="mt-6 max-w-[560px] font-body text-[17px] leading-snug font-medium text-pw-secondary md:text-[21px]">
      {children}
    </p>
  );
}

function Buttons({ children }: { children: React.ReactNode }) {
  return <div className="mt-8 flex flex-wrap gap-3">{children}</div>;
}

/** Up to three stats: 38px numbers over 14px labels. */
function Stats({ label, stats }: { label: string; stats: { value: string; label: string }[] }) {
  return (
    <div className="mt-8 flex flex-col gap-3">
      <p className="font-display text-[14px] font-bold tracking-[0.12em] text-pw-muted md:text-[15px]">{label}</p>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        {stats.map((s) => (
          // The label comes first for a screen reader (a dt before its dd) and shows under the number
          <div key={s.label} className="flex flex-col-reverse">
            <dt className="mt-1.5 font-display text-[13px] font-semibold tracking-[0.08em] text-pw-muted md:text-[14px]">
              {s.label}
            </dt>
            <dd className="font-num text-[34px] leading-none font-bold text-pw-strong md:text-[38px]">{s.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ── After a race ─────────────────────────────────────────────────────────────

export function AfterRaceHero({
  briefing,
  picture,
  detail,
  standings,
}: {
  briefing: Briefing;
  picture: PodiumPicture;
  detail: RaceDetail | undefined;
  standings: StandingsResponse | undefined;
}) {
  const winner = picture.podium[0];
  const { name, sub } = splitWinTitle(briefing.title);
  const results = new Map((detail?.results ?? []).map((r) => [r.driver.ref, r]));
  const winnerMs = winner ? (results.get(winner.driverRef)?.time_millis ?? null) : null;
  // The win count only from standings that hold this race's Grand Prix, never an older table or one stored after
  // the sprint
  const current =
    standings && standings.round === standingsRound(briefing) && holdsGrandPrix(standings) ? standings : undefined;
  const surname = (ref: string, fallback: string) =>
    current?.driver_standings?.find((d) => d.driver_ref === ref)?.surname ?? fallback.split(" ").at(-1) ?? fallback;
  const second = picture.podium[1];
  const standfirst = winner
    ? afterRaceStandfirst({
        winner: name,
        grid: winner.grid,
        wins: current?.driver_standings?.find((d) => d.driver_ref === winner.driverRef)?.wins ?? null,
        season: detail?.season ?? current?.season ?? null,
        second: second
          ? { name: surname(second.driverRef, second.name), ms: results.get(second.driverRef)?.time_millis ?? null }
          : null,
        winnerMs,
      })
    : null;

  return (
    <HeroFrame
      labelledBy={HEADING}
      from={winner ? getTeamHexColor(winner.teamId) : "var(--color-pw-red)"}
      to={winner ? getTeamDarkHexColor(winner.teamId) : "var(--color-pw-red-dark)"}
      numeral={!!winner}
      photo={bigPhoto(winner?.headshotUrl)}
    >
      <Tag>RACE RESULT</Tag>
      <Meta>{afterRaceMeta(briefing.meta, briefing.eyebrow)}</Meta>
      <HeroTitle name={name} sub={sub} subColor={sublineColor(winner?.teamId)} />
      {standfirst && <Standfirst>{standfirst}</Standfirst>}
      {picture.podium.length > 0 && (
        // Beside the slab (from 1200px) the rows stop 24px short of its foot, 48% of the hero's width (HeroFrame): the
        // slab's edge leans left as it falls, so that's where it comes closest. The row's own width picks the name
        <ol
          aria-label="Podium"
          className="@container mt-8 flex w-full flex-col gap-2 min-[1200px]:max-w-[min(760px,calc(48cqw_-_max(0px,(100cqw_-_1440px)/2)_-_64px))]"
        >
          {picture.podium.map((p) => {
            const r = results.get(p.driverRef);
            const time = !r
              ? ""
              : p.position === 1
                ? formatRaceTime(r.time_millis)
                : formatGap(r.time_millis, winnerMs, r.status);
            const from = p.grid === 0 ? "from the pit lane" : `from P${p.grid}`;
            const fastest = r?.fastest_lap_rank === 1;
            return (
              // Below 390px the gaps and right padding tighten (12 to 8px, 24 to 16px), so a winner's "from the pit
              // lane" fits beside his race time on a 360px phone
              <li
                key={p.driverRef}
                className="slant flex h-16 items-center gap-3 bg-pw-raised/95 pr-6 [--slant:10px] max-[390px]:gap-2 max-[390px]:pr-4 md:h-[72px] md:gap-4 md:pr-8 md:[--slant:12px]"
              >
                <span
                  className={cn(
                    "flex h-full w-12 shrink-0 items-center justify-center pl-2 font-display text-[32px] font-extrabold italic md:w-16 md:text-[48px]",
                    p.position === 1 ? "bg-pw-strong text-pw-ground" : "bg-pw-tile text-pw-strong",
                  )}
                >
                  {p.position}
                </span>
                <Face
                  code={p.code}
                  headshotUrl={bigPhoto(p.headshotUrl)}
                  teamId={p.teamId}
                  size={60}
                  className="size-12! md:size-[60px]!"
                />
                {/* A row under 600px (a phone, or beside a narrow slab) has room for the surname and the grid slot; a
                    wider one, the full name and the fastest lap */}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-display text-[20px] leading-tight font-extrabold italic text-pw-strong md:text-[28px]">
                    <span className="@min-[600px]:hidden">{caps(surname(p.driverRef, p.name))}</span>
                    <span className="hidden @min-[600px]:inline">{caps(p.name)}</span>
                  </span>
                  {/* Only the team name gives way, so a phone always shows where he started */}
                  <span className="flex min-w-0 font-body text-[13px] text-pw-muted md:text-[14px]">
                    <span className="truncate">{p.team}</span>
                    <span className="shrink-0 whitespace-pre"> · {from}</span>
                    {fastest && (
                      <span className="hidden shrink-0 whitespace-pre @min-[600px]:inline"> · fastest lap</span>
                    )}
                  </span>
                </span>
                {time && (
                  <span className="shrink-0 font-num text-[18px] font-bold text-pw-text md:text-[23px]">{time}</span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <Buttons>
        <HeroButton href={`/races/${picture.raceId}`} filled>
          FULL RESULT
        </HeroButton>
        <HeroButton href="#ask">ASK ABOUT THIS RACE</HeroButton>
      </Buttons>
    </HeroFrame>
  );
}

// ── Race week ────────────────────────────────────────────────────────────────

/**
 * The circuit's line: "YAS MARINA CIRCUIT · 5.281 KM · 16 TURNS" (length and turns from circuits.ts). Each number
 * keeps its unit, and each dot the part before it, so a narrow line breaks only between parts ("16 TURNS" never
 * leaves "TURNS" alone on a phone).
 */
export function circuitLine(circuit: string): string {
  const meta = getCircuitMeta(circuit);
  const parts = [circuit];
  if (meta?.lengthKm) parts.push(`${meta.lengthKm.toFixed(3)}\u00a0km`);
  if (meta?.turns) parts.push(`${meta.turns}\u00a0turns`);
  return caps(parts.join("\u00a0· "));
}

/**
 * The circuit's outline, drawing in once (a line, not text: DESIGN.md allows 1.8 to 3.5s). Each drawing sits on a
 * square (a 500 × 500 viewBox), so `fill` takes its box's whole square, as the race week hero's slab gives it, with
 * a finer line for the bigger drawing; otherwise a 4:3 box the width of its column.
 */
export function CircuitOutline({
  circuit,
  duration = 2.4,
  fill = false,
}: {
  circuit: string;
  duration?: number;
  fill?: boolean;
}) {
  const key = getCircuitMeta(circuit)?.key;
  const path = key ? circuitPaths[key] : undefined;
  if (!path) return null;
  return (
    <div className={cn("relative w-full", fill ? "h-full" : "aspect-[4/3]")} aria-hidden="true" data-outline>
      <DrawPath
        d={path.d}
        viewBox={path.viewBox}
        color="var(--color-pw-strong)"
        strokeWidth={fill ? 3 : 4}
        outlined
        duration={duration}
        className="absolute inset-0 h-full w-full"
      />
    </div>
  );
}

export function RaceWeekHero({
  briefing,
  picture,
  stale,
}: {
  briefing: Briefing;
  picture: SessionsPicture;
  stale: boolean;
}) {
  const round = roundOf(briefing.eyebrow);
  const { name, sub } = raceWeekName(briefing.title, round);
  const span = weekendSpan(picture.sessions) ?? splitStartText(picture.raceStartText)?.day ?? null;
  const meta = [round ? `Round ${round.round} of ${round.of}` : null, span].filter(Boolean).join(" · ");
  const start = picture.raceStartText.replace(", ", " · ");

  return (
    <HeroFrame
      labelledBy={HEADING}
      from="var(--color-pw-red)"
      to="var(--color-pw-red-dark)"
      art={<CircuitOutline circuit={picture.circuit} fill />}
    >
      <Tag>RACE WEEK</Tag>
      {meta && <Meta>{meta}</Meta>}
      <HeroTitle name={name} sub={sub} subClass="text-pw-red-text" />
      <p className="mt-5 font-display text-[15px] font-semibold tracking-[0.08em] text-pw-meta md:text-[17px]">
        {circuitLine(picture.circuit)}
      </p>
      <div className="mt-8 flex flex-col gap-3">
        {/* The countdown runs on the page's own clock, so it stays when the briefing is out of date */}
        {briefing.phase === "countdown" ? (
          <CountdownBoxes start={picture.raceStart} large />
        ) : (
          <p className="font-display text-[32px] font-extrabold italic tracking-[0.04em] text-pw-strong md:text-[40px]">
            {stale ? "UPDATING" : briefing.phase === "under_way" ? "RACE UNDER WAY" : "RESULTS SOON"}
          </p>
        )}
        <p className="font-display text-[16px] font-semibold tracking-[0.04em] text-pw-text">
          {briefing.phase === "countdown" ? start : `Lights out ${start}`}
        </p>
      </div>
      <Buttons>
        <HeroButton href="#weekend" filled>
          RACE WEEKEND
        </HeroButton>
        <HeroButton href="#ask">ASK ABOUT THIS RACE</HeroButton>
      </Buttons>
    </HeroFrame>
  );
}

// ── The off-season ───────────────────────────────────────────────────────────

/**
 * The champion's hero once the standings are complete (`champion`, from offSeasonChampion: the season's last round,
 * never a partial table); else the season's name. The briefing's intro is TEAM RADIO's greeting, so neither hero
 * repeats it. `tally` is the champion's line in the title fight, with his wins, podiums and starts from pole.
 */
export function OffSeasonHero({
  briefing,
  season,
  rows,
  champion,
  tally,
}: {
  briefing: Briefing;
  season: number;
  rows: DriverRow[];
  champion: { code: string; line: BriefingLine | undefined } | null;
  tally: TitleFightDriver | undefined;
}) {
  const top = rows[0];
  const r = roundOf(briefing.meta);

  if (!champion || !top || !r) {
    return (
      <HeroFrame labelledBy={HEADING} from="var(--color-pw-red)" to="var(--color-pw-red-dark)">
        <Tag>OFF-SEASON</Tag>
        <Meta>{briefing.meta}</Meta>
        <HeroTitle name={briefing.title} sub={null} />
        <Buttons>
          <HeroButton href="/standings" filled>
            STANDINGS
          </HeroButton>
          <HeroButton href="#ask">ASK THE ENGINEER</HeroButton>
        </Buttons>
      </HeroFrame>
    );
  }

  const line = champion.line;
  const face = line?.drivers.find((d) => d.code === champion.code);
  const teamId = top.teamRef;
  // Said once: the stats carry his wins, podiums and starts from pole, and the sentence his total and margin. Without
  // the stats (an older API, or a round without results), the engineer's line says wins, total and margin together
  const stats = championStats(tally);
  const standfirst =
    (stats.some((s) => s.label.startsWith("WIN")) ? championStandfirst(top, rows[1]) : null) ?? line?.detail ?? null;

  return (
    <HeroFrame
      labelledBy={HEADING}
      from={teamId ? getTeamHexColor(teamId) : "var(--color-pw-red)"}
      to={teamId ? getTeamDarkHexColor(teamId) : "var(--color-pw-red-dark)"}
      numeral
      photo={bigPhoto(face?.headshotUrl)}
    >
      <Tag>CHAMPION</Tag>
      <Meta>{briefing.meta}</Meta>
      <HeroTitle name={top.surname} sub={`${season} champion`} subColor={sublineColor(teamId)} />
      {standfirst && <Standfirst>{standfirst}</Standfirst>}
      {stats.length > 0 && <Stats label={`THE ${season} SEASON`} stats={stats} />}
      <Buttons>
        <HeroButton href="/standings" filled>
          FINAL STANDINGS
        </HeroButton>
        <HeroButton href="#ask">ASK THE ENGINEER</HeroButton>
      </Buttons>
    </HeroFrame>
  );
}
