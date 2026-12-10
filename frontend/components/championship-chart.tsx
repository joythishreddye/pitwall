"use client";

import { useRef, useState, useCallback, useEffect, type CSSProperties } from "react";
import { gsap, useGSAP, DrawSVGPlugin, respectsReducedMotion } from "@/lib/gsap";
import { getTeamHexColor } from "@/lib/constants/teams";
import { cn } from "@/lib/utils";
import { formatPoints } from "@/lib/format";
import { pointsAxis } from "@/lib/standings";
import type { ConstructorProgression, DriverProgression } from "@/lib/schemas/standings";

void DrawSVGPlugin;

// ---------------------------------------------------------------------------
// SVG coordinate system
//
// The chart is SVG_H tall, or in fill mode as tall as its column leaves it (at least SVG_H). svgW, and svgH in
// fill mode, are measured at runtime via ResizeObserver so the viewBox always matches the DOM element 1:1 — no
// preserveAspectRatio scaling, no blank space, no centring artefacts.
// ---------------------------------------------------------------------------
const SVG_H = 240;
const PAD = { t: 20, r: 24, b: 44, l: 48 };
// Axis labels: 11px is DESIGN.md's floor
const AXIS_FONT_PX = 11;
const TICK_LABEL_GAP_PX = 8;

function innerW(svgW: number) {
  return Math.max(0, svgW - PAD.l - PAD.r);
}
function innerH(svgH: number) {
  return Math.max(0, svgH - PAD.t - PAD.b);
}
function xScale(round: number, maxRound: number, svgW: number): number {
  return PAD.l + ((round - 1) / Math.max(maxRound - 1, 1)) * innerW(svgW);
}
function yScale(pts: number, maxPts: number, svgH: number): number {
  return PAD.t + innerH(svgH) - (pts / Math.max(maxPts, 1)) * innerH(svgH);
}
function buildPath(
  rounds: number[],
  points: number[],
  maxRound: number,
  maxPts: number,
  svgW: number,
  svgH: number
): string {
  if (!rounds.length || svgW <= 0) return "";
  return rounds
    .map(
      (r, i) =>
        `${i === 0 ? "M" : "L"}${xScale(r, maxRound, svgW).toFixed(1)} ${yScale(points[i], maxPts, svgH).toFixed(1)}`
    )
    .join(" ");
}

// ---------------------------------------------------------------------------
// ChartLine — shared shape for driver-mode and constructor-mode
// ---------------------------------------------------------------------------
interface ChartLine {
  id: string;
  label: string;
  teamRef: string;
  rounds: number[];
  points: number[];
  /** Second driver per team gets a dashed stroke */
  dash: boolean;
}

/** One line per driver; leading scorer per team = solid, teammate = dashed */
function toDriverLines(progressions: DriverProgression[]): ChartLine[] {
  const byTeam = new Map<string, DriverProgression[]>();
  for (const p of progressions) {
    const arr = byTeam.get(p.constructor_ref) ?? [];
    arr.push(p);
    byTeam.set(p.constructor_ref, arr);
  }
  const lines: ChartLine[] = [];
  for (const [teamRef, drivers] of byTeam.entries()) {
    const sorted = [...drivers].sort((a, b) => {
      const aLast = a.points[a.points.length - 1] ?? 0;
      const bLast = b.points[b.points.length - 1] ?? 0;
      return bLast - aLast;
    });
    sorted.forEach((d, i) => {
      lines.push({
        id: d.driver_ref,
        label: d.surname.toUpperCase(),
        teamRef,
        rounds: d.rounds,
        points: d.points,
        dash: i >= 1,
      });
    });
  }
  return lines;
}

/** The drivers whose lines are dashed: everyone but the top scorer of each team. */
export function dashedDriverRefs(progressions: DriverProgression[]): Set<string> {
  return new Set(toDriverLines(progressions).filter((l) => l.dash).map((l) => l.id));
}

/**
 * A line's mark in the legend: a team-colour square, or a dashed bar for a dashed line. Only /standings' legend
 * squares glow, a departure DESIGN.md lists; the homepage's compact legend and its points list don't.
 */
function swatchStyle(hex: string, dash: boolean, glow: boolean): CSSProperties {
  return dash
    ? {
        display: "inline-block",
        width: 16,
        height: 2,
        marginBottom: 1,
        background: `repeating-linear-gradient(90deg, ${hex} 0 4px, transparent 4px 8px)`,
      }
    : {
        display: "inline-block",
        width: 8,
        height: 8,
        backgroundColor: hex,
        ...(glow ? { boxShadow: `0 0 5px ${hex}88` } : {}),
      };
}

/** A driver's legend mark, for a list beside the compact chart: the homepage's points under the title fight. */
export function LineSwatch({ teamRef, dash }: { teamRef: string; dash: boolean }) {
  return <span aria-hidden="true" className="shrink-0" style={swatchStyle(getTeamHexColor(teamRef), dash, false)} />;
}

/** One line per team, from the team progression: summing the drivers' lines left out every driver outside the
 *  drivers' chart (its top 5), so most teams were missing and the rest short of their points. */
function toTeamLines(teams: ConstructorProgression[]): ChartLine[] {
  return teams.map((t) => ({
    id: t.constructor_ref,
    label: t.name,
    teamRef: t.constructor_ref,
    rounds: t.rounds,
    points: t.points,
    dash: false,
  }));
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface TooltipState {
  round: number;
  px: number;
  py: number;
}

export interface ChampionshipChartProps {
  progressions: DriverProgression[];
  /** Every team's points round by round, drawn in constructors mode */
  teams?: ConstructorProgression[];
  roundLabels?: Record<number, string>;
  mode?: "drivers" | "constructors";
  /**
   * Compact mode: hides scanner, tooltip, and driver toggles.
   * Grid lines and axes are always shown — compact is for embedding in a
   * smaller card without interactive controls, not for stripping the chart.
   */
  compact?: boolean;
  /**
   * How long the lines take to draw: 0.3 s, settled before the UI check reads the page (DESIGN.md, Motion),
   * or longer where DESIGN.md makes an exception (the homepage's title fight draws in 2.4 s).
   */
  drawSeconds?: number;
  /**
   * Fill mode: the chart grows to the height its flex column leaves it, at least 240 px (the homepage's title
   * fight beside the briefing). Its own height never sizes the column, and a change of height redraws the lines
   * at the new scale without drawing them in again.
   */
  fillHeight?: boolean;
  /**
   * Leave the legend out: the homepage's title fight lists each driver's points with his line's mark under the
   * chart, which would say the legend twice. In fill mode, whatever takes the legend's place under the chart must be
   * in the layout from the first render too, so the chart's height is settled before its lines draw.
   */
  hideLegend?: boolean;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
export function ChampionshipChart({
  progressions,
  teams,
  roundLabels,
  mode = "drivers",
  compact = false,
  drawSeconds = 0.3,
  fillHeight = false,
  hideLegend = false,
}: ChampionshipChartProps) {
  // ── Refs ──────────────────────────────────────────────────────────────────
  // containerRef is on the permanent outermost wrapper and NEVER moves,
  // regardless of loading state. This is critical: the ResizeObserver and
  // tooltip positioning both depend on it always being attached.
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const scannerRef = useRef<SVGLineElement>(null);
  // Fill mode only: the space the lines take, which the chart is drawn over
  const areaRef = useRef<HTMLDivElement>(null);
  // The data and mode whose lines last drew in: a change of width alone doesn't draw them in again
  const drawnRef = useRef<{ data: unknown; mode: string } | null>(null);

  // ── State ─────────────────────────────────────────────────────────────────
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  // Measured container width in CSS pixels. 0 = not yet measured.
  const [svgW, setSvgW] = useState(0);
  // The chart's height: SVG_H, or in fill mode the measured height of its area
  const [svgH, setSvgH] = useState(SVG_H);

  // ── ResizeObserver ────────────────────────────────────────────────────────
  // Runs once on mount. containerRef.current is always the permanent wrapper
  // div — it is never null when this effect fires.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setSvgW(w);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Derived data ──────────────────────────────────────────────────────────
  const lines =
    mode === "constructors" ? toTeamLines(teams ?? []) : toDriverLines(progressions);

  const allRounds = lines.flatMap((l) => l.rounds);
  const maxRound = allRounds.length ? Math.max(...allRounds) : 20;
  const allPts = lines.flatMap((l) => l.points);
  // The axis runs to a round number past the leader, with a gridline at each round step
  const axis = pointsAxis(allPts.length ? Math.max(...allPts) : 400);
  const maxPts = axis.max;
  const hasLines = lines.length > 0;

  // ── Fill mode: the height left for the lines ─────────────────────────────
  // Measured from the area, which is in the layout from the first render (with the legend under it), so the
  // lines first draw at their final height. The chart sits over the area out of flow: its own height can't
  // stretch the column it's measuring.
  useEffect(() => {
    const el = areaRef.current;
    if (!fillHeight || !el) return;
    const measure = () => {
      const h = Math.floor(el.getBoundingClientRect().height);
      if (h > 0) setSvgH(Math.max(SVG_H, h));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fillHeight, hasLines]);

  const tickStep = maxRound <= 10 ? 1 : maxRound <= 20 ? 2 : 5;
  const ticks = Array.from(
    { length: Math.ceil(maxRound / tickStep) },
    (_, i) => Math.min((i + 1) * tickStep, maxRound)
  ).filter((r, i, arr) => arr.indexOf(r) === i);
  if (maxRound > 0 && !ticks.includes(1)) ticks.unshift(1);

  // The homepage's compact chart is in the new look (DESIGN.md: Barlow Condensed numbers, 13px at the least, the
  // pw-* greys); the Standings page keeps the old look until it's rebuilt (Known departures)
  const axisPx = compact ? 13 : AXIS_FONT_PX;
  const axisFamily = compact ? "var(--font-display)" : "var(--font-mono)";
  const axisFill = compact ? "var(--color-pw-muted)" : "var(--color-f1-muted)";
  const gridStroke = compact ? "var(--color-pw-rule)" : "var(--color-f1-grid)";

  // Tick labels that would overlap a neighbour are dropped (their tick marks stay). Working from the latest
  // round leftwards keeps the most recent label. JetBrains Mono advances 0.6em per character, and Barlow
  // Condensed's numerals less, so 0.6em is safe for both.
  const labelWidth = (r: number) => (roundLabels?.[r] ?? String(r)).length * axisPx * 0.6;
  const labeledTicks = new Set<number>();
  let leftEdge = Infinity;
  for (const r of [...ticks].reverse()) {
    const x = xScale(r, maxRound, svgW);
    const half = labelWidth(r) / 2;
    if (x + half + TICK_LABEL_GAP_PX <= leftEdge) {
      labeledTicks.add(r);
      leftEdge = x - half;
    }
  }

  // ── GSAP animation ────────────────────────────────────────────────────────
  // Solid lines: DrawSVG left-to-right draw.
  // Dashed lines: DrawSVG overwrites strokeDasharray, so we cannot use it on dashed paths. A clip-path wipe
  //   uncovers them left to right instead, with the same duration and ease: a fade-in at full length showed the
  //   teammate's line ahead of the leader's while the solid lines were still drawing.
  //   Each kind is animated only if the chart has some: the constructors chart has no dashed lines, and GSAP
  //   logs a warning for a selector that matches nothing.
  // The lines draw in once for each set of data: the first measured width draws them, and a later change of width
  //   (a resize, a phone turned, a scrollbar) only redraws their paths at the new size. A drawn line keeps no dash or
  //   clip, so it shows whole at any width; one still drawing in fill mode follows its new length ("live").
  const shownData = mode === "constructors" ? teams : progressions;
  const { contextSafe } = useGSAP(
    () => {
      if (!lines.length || svgW === 0 || !svgRef.current) return;
      const drawn = drawnRef.current;
      if (drawn && drawn.data === shownData && drawn.mode === mode) return;
      drawnRef.current = { data: shownData, mode };
      // Reverting the animations (on unmount, or React's second mount in development) forgets the draw, so the
      // lines draw in again when they next mount
      const forget = () => {
        drawnRef.current = null;
      };
      const solid = svgRef.current.querySelectorAll(".chart-line");
      const dashed = svgRef.current.querySelectorAll(".chart-line-dash");
      if (respectsReducedMotion()) {
        if (solid.length) gsap.set(solid, { opacity: 0.85 });
        if (dashed.length) gsap.set(dashed, { opacity: 0.85 });
        return forget;
      }
      if (solid.length) {
        gsap.from(solid, {
          // live: in fill mode a line opened beside the chart can change its height, and so the lines' lengths,
          // while they draw
          drawSVG: fillHeight ? "0% live" : "0%",
          // 0.3 s by default, so the chart is complete when it's judged (DESIGN.md, Motion)
          duration: drawSeconds,
          ease: "pitwall-accel",
          // A drawn line keeps no dash, so a later change of size can't cut it short or leave a gap in it. Cleared
          // once the tween is done: DrawSVG writes its last dash after the tween's own clearProps, which left a dash
          // the old length on the line
          onComplete: () => {
            gsap.set(solid, { clearProps: "strokeDasharray,strokeDashoffset" });
          },
        });
      }
      if (dashed.length) {
        gsap.fromTo(
          dashed,
          { clipPath: "inset(0 100% 0 0)" },
          {
            clipPath: "inset(0 0% 0 0)",
            duration: drawSeconds,
            ease: "pitwall-accel",
            // a drawn line keeps no clip
            clearProps: "clipPath",
          }
        );
      }
      return forget;
    },
    // only the shown mode's data: the other tab's data landing mustn't replay this one's lines
    { scope: svgRef, dependencies: [shownData, mode, svgW] }
  );

  // ── Mouse handler ─────────────────────────────────────────────────────────
  // svgW === CSS pixel width of the SVG element, so mouse X maps 1:1 to SVG
  // user-unit X — no scale factor needed.
  // Handlers wrap their GSAP work in contextSafe at event time, so tweens
  // join the useGSAP context (and are cleaned up) without touching refs
  // during render.
  const handleMouseMove = useCallback(
    (e: React.MouseEvent<SVGSVGElement>) => {
      contextSafe(() => {
        if (compact || !svgRef.current || !scannerRef.current || svgW === 0) return;
        const svgRect = svgRef.current.getBoundingClientRect();
        const containerRect = containerRef.current!.getBoundingClientRect();
        const iW = innerW(svgW);
        const mouseX = e.clientX - svgRect.left;
        const clampedX = Math.max(PAD.l, Math.min(PAD.l + iW, mouseX));
        const rawRound = ((clampedX - PAD.l) / iW) * (maxRound - 1) + 1;
        const round = Math.round(Math.max(1, Math.min(maxRound, rawRound)));

        gsap.to(scannerRef.current, {
          attr: { x1: xScale(round, maxRound, svgW), x2: xScale(round, maxRound, svgW) },
          duration: 0.08,
          ease: "none",
        });
        setTooltip({
          round,
          px: e.clientX - containerRect.left,
          py: e.clientY - containerRect.top,
        });
      })();
    },
    [compact, maxRound, svgW, contextSafe]
  );

  const handleMouseLeave = useCallback(() => setTooltip(null), []);

  // ── Toggle ────────────────────────────────────────────────────────────────
  const toggleLine = useCallback(
    (id: string) => {
      contextSafe(() => {
        if (!svgRef.current) return;
        const isHiding = !hiddenIds.has(id);
        const el = svgRef.current.querySelector(`[data-id="${id}"]`);
        if (el) gsap.to(el, { opacity: isHiding ? 0 : 0.85, duration: 0.25, ease: "pitwall-accel" });
        setHiddenIds((prev) => {
          const next = new Set(prev);
          if (isHiding) next.add(id);
          else next.delete(id);
          return next;
        });
      })();
    },
    [hiddenIds, contextSafe]
  );

  // ── Tooltip data ──────────────────────────────────────────────────────────
  const tooltipRows =
    tooltip && !compact
      ? lines
          .filter((l) => !hiddenIds.has(l.id))
          .map((l) => {
            const rIdx = l.rounds.indexOf(tooltip.round);
            const prevRoundIdx =
              rIdx > 0
                ? rIdx - 1
                : l.rounds.reduce((best, r, i) => (r < tooltip.round ? i : best), -1);
            const pts = rIdx >= 0 ? l.points[rIdx] : null;
            const prevPts = prevRoundIdx >= 0 ? l.points[prevRoundIdx] : 0;
            const scored = pts != null ? pts - prevPts : null;
            return { ...l, pts, scored };
          })
          .filter((l) => l.pts != null)
          .sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0))
          // every team, as the legend lists them; the top 5 drivers
          .slice(0, mode === "constructors" ? undefined : 5)
      : [];

  const isLeftHalf = (tooltip?.px ?? 0) < svgW / 2;
  // the tooltip opens on the cursor's roomier side; when even that side is narrower than the tooltip (mid-chart on a
  // phone), it sits against the chart's far edge instead of shrinking and cutting "CADILLAC F1 TEAM" short
  const tooltipMaxW = mode === "constructors" ? 240 : 200;
  const tooltipFits = tooltip
    ? (isLeftHalf ? svgW - tooltip.px : tooltip.px) - 14 >= tooltipMaxW
    : true;
  const tooltipRoundLabel =
    tooltip && roundLabels?.[tooltip.round]
      ? roundLabels[tooltip.round]
      : tooltip
      ? `Round ${tooltip.round}`
      : "";

  // ── Render ────────────────────────────────────────────────────────────────
  // The permanent wrapper div is ALWAYS rendered first so containerRef is
  // always attached when useEffect fires. Loading state and width-pending
  // state are handled inside it, not via early returns.
  const iH = innerH(svgH);
  return (
    <div ref={containerRef} className={cn("relative w-full select-none", fillHeight && "flex flex-1 flex-col")}>

      {/* Loading state — shown while the mode's lines are empty */}
      {!lines.length && (
        <div className="h-[240px] flex items-center justify-center">
          <span className="font-data text-xs text-f1-muted tracking-widest uppercase">
            Loading progression data...
          </span>
        </div>
      )}

      {/* Fill mode: the space the lines take, at least 240 px; the chart is drawn over it, from the container's top */}
      {hasLines && fillHeight && <div ref={areaRef} className="min-h-[240px] flex-1" />}

      {/* Width pending — shown on first render before ResizeObserver fires */}
      {hasLines && !fillHeight && svgW === 0 && (
        <div style={{ height: SVG_H }} />
      )}

      {/* Chart — only rendered once both data and container width are known */}
      {lines.length > 0 && svgW > 0 && (
        <>
          <svg
            ref={svgRef}
            // viewBox matches the SVG element dimensions exactly (1:1).
            // No preserveAspectRatio scaling → content always fills the element.
            viewBox={`0 0 ${svgW} ${svgH}`}
            width="100%"
            height={svgH}
            className={fillHeight ? "absolute inset-x-0 top-0" : undefined}
            onMouseMove={handleMouseMove}
            onMouseLeave={handleMouseLeave}
            aria-label="Championship points progression"
            role="img"
          >
            {/* Grid lines at the axis's round steps — always shown (compact only hides controls) */}
            {axis.ticks.map((tick) => {
              const y = PAD.t + iH * (1 - tick / maxPts);
              return (
                <g key={tick}>
                  <line
                    x1={PAD.l}
                    y1={y}
                    x2={PAD.l + innerW(svgW)}
                    y2={y}
                    stroke={gridStroke}
                    strokeWidth={0.5}
                    strokeDasharray="4 4"
                  />
                  <text
                    x={PAD.l - 6}
                    y={y + 4}
                    fill={axisFill}
                    fontSize={axisPx}
                    textAnchor="end"
                    fontFamily={axisFamily}
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* X-axis baseline */}
            <line
              x1={PAD.l}
              y1={PAD.t + iH}
              x2={PAD.l + innerW(svgW)}
              y2={PAD.t + iH}
              stroke={gridStroke}
              strokeWidth={0.5}
            />

            {/* X-axis ticks & labels — always shown */}
            {ticks.map((r) => {
              const x = xScale(r, maxRound, svgW);
              return (
                <g key={r}>
                  <line
                    x1={x}
                    y1={PAD.t + iH}
                    x2={x}
                    y2={PAD.t + iH + 4}
                    stroke={gridStroke}
                    strokeWidth={0.5}
                  />
                  {labeledTicks.has(r) && (
                    <text
                      x={x}
                      y={PAD.t + iH + 14}
                      fill={axisFill}
                      fontSize={axisPx}
                      textAnchor="middle"
                      fontFamily={axisFamily}
                    >
                      {roundLabels?.[r] ?? String(r)}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Data lines */}
            {lines.map((l) => {
              const hex = getTeamHexColor(l.teamRef);
              const d = buildPath(l.rounds, l.points, maxRound, maxPts, svgW, svgH);
              if (!d) return null;
              return (
                <path
                  key={l.id}
                  className={l.dash ? "chart-line-dash" : "chart-line"}
                  data-id={l.id}
                  d={d}
                  stroke={hex}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={l.dash ? "6 4" : undefined}
                  fill="none"
                  opacity={0.85}
                />
              );
            })}

            {/* Cursor scanner — interactive mode only */}
            {!compact && (
              <line
                ref={scannerRef}
                x1={PAD.l}
                y1={PAD.t}
                x2={PAD.l}
                y2={PAD.t + iH}
                stroke="var(--color-f1-cyan)"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={tooltip ? 0.6 : 0}
              />
            )}
          </svg>

          {/* Tooltip — interactive mode only */}
          {!compact && tooltip && tooltipRows.length > 0 && (
            <div
              // wider for teams: "CADILLAC F1 TEAM" was cut short at 200px; w-max keeps it its own width wherever
              // it sits
              className={cn(
                "pointer-events-none absolute z-20 w-max min-w-[160px] bg-f1-dark-2 border border-f1-grid",
                mode === "constructors" ? "max-w-[240px]" : "max-w-[200px]"
              )}
              style={{
                ...(isLeftHalf
                  ? tooltipFits
                    ? { left: `${tooltip.px + 14}px` }
                    : { right: 0 }
                  : tooltipFits
                    ? { right: `calc(100% - ${tooltip.px}px + 14px)` }
                    : { left: 0 }),
                top: `${Math.max(4, tooltip.py - 10)}px`,
              }}
            >
              <div className="px-3 py-1.5 border-b border-f1-grid">
                <span className="font-data text-xs text-f1-muted tabular-nums">
                  {tooltipRoundLabel}
                </span>
              </div>
              <div className="py-1">
                {tooltipRows.map((row, idx) => {
                  const hex = getTeamHexColor(row.teamRef);
                  return (
                    <div
                      key={row.id}
                      className={cn(
                        "flex items-center gap-2 px-3 py-[3px]",
                        idx === 0 && "bg-white/[0.02]"
                      )}
                    >
                      <span className="font-data tabular-nums text-[11px] text-f1-muted w-3 shrink-0">
                        {idx + 1}
                      </span>
                      <div
                        className="shrink-0"
                        style={{
                          width: 8,
                          height: 8,
                          backgroundColor: hex,
                          ...(row.dash
                            ? {
                                background: `repeating-linear-gradient(90deg, ${hex} 0 4px, transparent 4px 8px)`,
                                height: 2,
                                marginTop: 3,
                              }
                            : {}),
                        }}
                      />
                      <span className="text-[11px] font-semibold uppercase truncate flex-1">
                        {row.label}
                      </span>
                      <span className="font-data tabular-nums text-[11px] text-f1-text shrink-0">
                        {row.pts != null ? formatPoints(row.pts) : null}
                      </span>
                      {row.scored != null && (
                        <span
                          className={cn(
                            "font-data tabular-nums text-[11px] shrink-0",
                            row.scored > 0 ? "text-f1-green" : "text-f1-muted"
                          )}
                        >
                          +{formatPoints(row.scored)}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Legend — shown unless the page lists it itself (hideLegend), from the first render, so in fill mode the
          chart's height is settled before its lines draw. Compact = static labels; full = clickable toggles */}
      {lines.length > 0 && !hideLegend && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 px-1">
          {lines.map((l) => {
            const hex = getTeamHexColor(l.teamRef);
            const hidden = hiddenIds.has(l.id);
            const swatch = swatchStyle(hex, l.dash, !compact);

            if (compact) {
              return (
                <div
                  key={l.id}
                  className="flex items-center gap-1.5 font-display text-[13px] font-semibold tracking-[0.06em] uppercase"
                >
                  <span className="shrink-0" style={swatch} />
                  <span className="text-pw-muted">{l.label}</span>
                </div>
              );
            }

            return (
              <button
                key={l.id}
                onClick={() => toggleLine(l.id)}
                className={cn(
                  "flex items-center gap-1.5 text-[11px] font-semibold uppercase transition-opacity duration-150 cursor-pointer",
                  hidden ? "opacity-30" : "opacity-100"
                )}
                aria-label={`${hidden ? "Show" : "Hide"} ${l.label}`}
              >
                <span
                  className="shrink-0"
                  style={
                    hidden
                      ? l.dash
                        ? { ...swatch, background: `repeating-linear-gradient(90deg, var(--color-f1-muted) 0 4px, transparent 4px 8px)` }
                        : { ...swatch, backgroundColor: "var(--color-f1-muted)", boxShadow: "none" }
                      : swatch
                  }
                />
                <span className={hidden ? "text-f1-muted" : "text-f1-text"}>
                  {l.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
