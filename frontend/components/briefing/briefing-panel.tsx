"use client";

import { useId, useRef, useState } from "react";
import { Calendar, Flag, History, Minus, Plus, Shield, type LucideIcon } from "lucide-react";
import { gsap, useGSAP, respectsReducedMotion } from "@/lib/gsap";
import { getTeamHexColor } from "@/lib/constants/teams";
import type { BriefingLine } from "@/lib/schemas/briefing";
import { FaceTile } from "./face-tile";

const ICONS: Record<string, LucideIcon> = {
  calendar: Calendar,
  flag: Flag,
  history: History,
  shield: Shield,
};

interface BriefingPanelProps {
  intro: string;
  lines: BriefingLine[];
}

// The calls type in one after another, at full contrast, all of them in about 1 s: each takes its share of
// TYPE_SECONDS by its length, with a short gap before the next (his pick B on Nov 27; DESIGN.md, Motion)
const TYPE_SECONDS = 0.95;
const GAP_SECONDS = 0.01;

/**
 * The engineer's briefing: the intro, then one line per call. The calls type in, all within about 1 s; each
 * opens its detail. With reduced motion nothing types.
 */
export function BriefingPanel({ intro, lines }: BriefingPanelProps) {
  const scope = useRef<HTMLElement>(null);
  // Read once on the client: the panel renders only after the briefing loads, never on the server
  // Nothing to type with no lines (GSAP would have no targets to finish)
  const [typed, setTyped] = useState(() => respectsReducedMotion() || lines.length === 0);

  useGSAP(
    () => {
      if (typed || !scope.current) return;
      const calls = [...scope.current.querySelectorAll<HTMLElement>("[data-call]")];
      const length = (el: HTMLElement) => Math.max(1, el.textContent?.length ?? 0);
      const total = calls.reduce((n, el) => n + length(el), 0);
      const timeline = gsap.timeline({ onComplete: () => setTyped(true) });
      calls.forEach((el, i) => {
        timeline.fromTo(
          el,
          { clipPath: "inset(0 100% 0 0)" },
          {
            clipPath: "inset(0 0% 0 0)",
            duration: (TYPE_SECONDS * length(el)) / total,
            // one step a character, so it reads as typing
            ease: `steps(${length(el)})`,
          },
          i === 0 ? 0 : `+=${GAP_SECONDS}`,
        );
      });
    },
    { scope },
  );

  return (
    <section
      ref={scope}
      aria-labelledby="briefing-heading"
      className="flex flex-col border border-f1-grid bg-f1-dark-2"
    >
      <div className="flex items-center justify-between gap-3 border-b border-f1-grid px-4 py-3">
        <h2 id="briefing-heading" className="font-data text-[11px] uppercase tracking-widest text-f1-text">
          Engineer&apos;s briefing
        </h2>
        <p aria-live="polite" className="font-data text-[11px] uppercase tracking-widest text-f1-muted">
          {typed ? "Tap a line for details" : "Transmitting"}
        </p>
      </div>
      <p className="px-4 pt-3 text-sm leading-relaxed text-f1-muted">{intro}</p>
      <ul className="flex flex-col py-2">
        {lines.map((line, i) => (
          <Line key={`${line.tag}-${i}`} line={line} />
        ))}
      </ul>
    </section>
  );
}

function Line({ line }: { line: BriefingLine }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const Icon = line.icon ? ICONS[line.icon] : undefined;

  return (
    <li className="border-t border-f1-grid first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left transition-colors duration-100 hover:bg-f1-dark-3"
      >
        {/* One lead width on every line, so the calls line up */}
        <span className="flex w-[60px] shrink-0">
          <Lead line={line} Icon={Icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-data text-[11px] uppercase tracking-widest text-f1-muted">{line.tag}</span>
          <span data-call className="text-sm font-medium leading-snug text-f1-text">
            {line.call}
          </span>
        </span>
        {open ? (
          <Minus aria-hidden="true" className="h-4 w-4 shrink-0 text-f1-muted" />
        ) : (
          <Plus aria-hidden="true" className="h-4 w-4 shrink-0 text-f1-muted" />
        )}
      </button>
      <div id={detailId} hidden={!open} className="px-4 pb-3 pl-[5.5rem]">
        <p className="text-sm leading-relaxed text-f1-muted">{line.detail}</p>
      </div>
    </li>
  );
}

/** Up to two driver faces, else the line's icon (on its team's colour when it has one). */
function Lead({ line, Icon }: { line: BriefingLine; Icon: LucideIcon | undefined }) {
  if (line.drivers.length > 0) {
    return (
      // Two 32 px tiles overlap by 4 px: a tile showing a code (no photo) keeps all three letters
      <span aria-hidden="true" className="flex shrink-0 -space-x-1">
        {line.drivers.slice(0, 2).map((face) => (
          <FaceTile key={face.code} face={face} size={line.drivers.length > 1 ? 32 : 40} />
        ))}
      </span>
    );
  }
  const team = line.teamId ? getTeamHexColor(line.teamId) : null;
  return (
    <span
      aria-hidden="true"
      className="flex h-10 w-10 shrink-0 items-center justify-center border border-f1-grid bg-f1-dark-3 text-f1-muted"
      style={team ? { backgroundImage: `linear-gradient(160deg, ${team} 0%, transparent 80%)` } : undefined}
    >
      {Icon ? <Icon className="h-4 w-4" /> : null}
    </span>
  );
}
