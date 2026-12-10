"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  Calendar,
  CircleX,
  Flag,
  History,
  Mic,
  Minus,
  Plus,
  Radio,
  Send,
  Shield,
  type LucideIcon,
} from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";
import { useChat } from "@/lib/hooks/use-chat";
import { stripMarkdown } from "@/lib/format";
import { ASK_BOX_ID } from "@/lib/home";
import type { BriefingLine } from "@/lib/schemas/briefing";
import { cn } from "@/lib/utils";
import { Face, teamGradient } from "./parts";

const ICONS: Record<string, LucideIcon> = {
  calendar: Calendar,
  flag: Flag,
  history: History,
  out: CircleX,
  shield: Shield,
};

// Championship lines take the title colour; the rest are muted (DESIGN.md, The engineer's lines)
const TITLE_TAGS = new Set(["TITLE", "CHAMPION", "SECOND PLACE", "TEAMS", "CONSTRUCTORS"]);

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";
// The last 4 questions and their answers
const SHOWN = 8;

/**
 * TEAM RADIO, the engineer's panel: the greeting, the briefing's lines (each opens its detail), then ASK THE ENGINEER
 * with the 4 chips and the question box. The lines show at once, with no typing (his answer, Dec 2).
 */
export function TeamRadio({ intro, lines, chips }: { intro: string; lines: BriefingLine[]; chips: string[] }) {
  return (
    <section aria-labelledby="radio-heading" className="flex flex-col border border-pw-rule bg-pw-panel">
      <div className="flex min-h-[60px] flex-wrap items-center gap-x-4 gap-y-2 border-b border-pw-rule px-4 py-2.5 md:px-6">
        <h2
          id="radio-heading"
          className="slant inline-flex h-9 items-center gap-2 bg-pw-red px-4 font-display text-[17px] font-bold italic tracking-[0.1em] text-pw-strong [--slant:8px] md:text-[18px]"
        >
          <Radio aria-hidden="true" className="h-[18px] w-[18px]" strokeWidth={2.2} />
          TEAM RADIO
        </h2>
        <p className="font-display text-[14px] font-semibold tracking-[0.1em] text-pw-muted md:text-[16px]">
          YOUR AI RACE ENGINEER
        </p>
        <Waveform />
      </div>
      <p className="px-4 pt-5 pb-4 font-body text-[16px] leading-snug font-medium italic text-pw-secondary md:px-6 md:pt-[22px] md:pb-[18px] md:text-[18px]">
        {intro}
      </p>
      <ul aria-label="The briefing" className="flex flex-col">
        {lines.map((line) => (
          <Line key={`${line.tag}-${line.call}`} line={line} />
        ))}
      </ul>
      <AskBox chips={chips} />
    </section>
  );
}

/** A still radio waveform in the title colour: decoration, not a level meter. */
function Waveform() {
  const bars = [6, 12, 18, 10, 22, 14, 8, 16, 24, 12, 6, 14, 20, 9, 5];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 90 28"
      className="ml-auto hidden h-7 w-[90px] text-pw-title sm:block"
    >
      {bars.map((h, i) => (
        <rect key={i} x={i * 6} y={(28 - h) / 2} width={3} height={h} fill="currentColor" />
      ))}
    </svg>
  );
}

function Line({ line }: { line: BriefingLine }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const Icon = line.icon ? ICONS[line.icon] : undefined;

  return (
    <li className="border-t border-pw-rule">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-[72px] w-full cursor-pointer items-center gap-4 px-4 py-3 text-left transition-colors duration-100 ease-out hover:bg-pw-hover md:px-6"
      >
        {/* One lead width on every line, so the calls line up */}
        <span className="flex w-[52px] shrink-0">
          <Lead line={line} Icon={Icon} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className={cn(
              "font-display text-[13px] font-bold tracking-[0.14em] md:text-[14px]",
              TITLE_TAGS.has(line.tag) ? "text-pw-title" : "text-pw-muted",
            )}
          >
            {line.tag}
          </span>
          <span data-call className="font-body text-[16px] leading-snug font-semibold text-pw-text md:text-[18px]">
            {line.call}
          </span>
        </span>
        {open ? (
          <Minus aria-hidden="true" className="h-5 w-5 shrink-0 text-pw-muted" />
        ) : (
          <Plus aria-hidden="true" className="h-5 w-5 shrink-0 text-pw-muted" />
        )}
      </button>
      <div id={detailId} hidden={!open} className="px-4 pb-4 pl-[84px] md:px-6 md:pl-[92px]">
        <p className="font-body text-[15px] leading-relaxed text-pw-secondary md:text-[16px]">{line.detail}</p>
      </div>
    </li>
  );
}

/** Up to two driver faces, else the line's icon (on its team's gradient when it has one). */
function Lead({ line, Icon }: { line: BriefingLine; Icon: LucideIcon | undefined }) {
  if (line.drivers.length > 0) {
    const two = line.drivers.length > 1;
    return (
      // Two tiles overlap by 4px: a tile showing a code (no photo) keeps all three letters
      <span aria-hidden="true" className="flex shrink-0 -space-x-1">
        {line.drivers.slice(0, 2).map((face) => (
          <Face key={face.code} code={face.code} headshotUrl={face.headshotUrl} teamId={face.teamId} size={two ? 30 : 44} />
        ))}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center border border-pw-rule bg-pw-raised-2",
        line.icon === "out" ? "text-pw-red-text" : "text-pw-secondary",
      )}
      style={{ backgroundImage: teamGradient(line.teamId) }}
    >
      {Icon ? <Icon className="h-5 w-5" strokeWidth={2} /> : null}
    </span>
  );
}

/** ASK THE ENGINEER: the 4 chips, the last few answers and the question box. The chat is asked only from here. */
function AskBox({ chips }: { chips: string[] }) {
  const { messages, sendMessage, isLoading, error } = useChat({ storageKey: STORAGE_KEY });
  const [draft, setDraft] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const shown = messages.slice(-SHOWN);

  // Newest at the bottom: keep the thread scrolled to it as answers stream in
  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;
    // Send on an empty box puts the cursor in it, so Send never looks ready and does nothing
    if (!draft.trim()) {
      box.current?.focus();
      return;
    }
    void sendMessage(draft);
    setDraft("");
  };

  return (
    // The top bar's ASK THE ENGINEER jumps here (#ask)
    <div id={ASK_BOX_ID} className="scroll-mt-4 border-t border-pw-rule px-4 pt-5 pb-6 md:px-6">
      <h3 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-[0.12em] text-pw-muted">
        <Mic aria-hidden="true" className="h-4 w-4" strokeWidth={2.2} />
        ASK THE ENGINEER
      </h3>
      <ul aria-label="Try asking" className="mt-3 flex flex-wrap gap-2.5">
        {chips.map((chip) => (
          <li key={chip}>
            <button
              type="button"
              disabled={isLoading}
              onClick={() => void sendMessage(chip, { chip: true })}
              // Vertical padding, so a chip that wraps to two lines on a phone still reads (#142's note)
              className="group flex min-h-11 cursor-pointer text-left font-body text-[15px] leading-snug font-medium text-pw-secondary transition-colors duration-100 ease-out [--slant:6px] hover:text-pw-strong disabled:cursor-not-allowed disabled:text-pw-muted"
            >
              <SlantFace className="min-h-11 bg-pw-raised-2 px-[18px] py-2 transition-colors duration-100 ease-out group-hover:bg-pw-chip-hover group-disabled:bg-pw-raised-2">
                {chip}
              </SlantFace>
            </button>
          </li>
        ))}
      </ul>

      {shown.length > 0 && (
        <div
          ref={thread}
          role="log"
          aria-label="Answers"
          // A screen reader reads an answer once it's whole, not token by token
          aria-busy={isLoading}
          className="mt-4 flex max-h-[320px] flex-col gap-3 overflow-y-auto border-t border-pw-rule pt-4"
        >
          {shown.map((m) =>
            m.role === "user" ? (
              <p key={m.id} className="font-display text-[15px] font-bold tracking-[0.04em] text-pw-strong">
                {m.content}
              </p>
            ) : (
              <p key={m.id} className="font-body text-[16px] leading-relaxed whitespace-pre-line text-pw-text">
                {m.content
                  ? stripMarkdown(m.content)
                  : m.isStreaming
                    ? "Transmitting…"
                    : "No answer came back. Try asking again."}
              </p>
            ),
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 font-body text-[15px] text-pw-red-text">
          {error}
        </p>
      )}

      <form onSubmit={ask} className="mt-4 flex">
        <label htmlFor="ask-input" className="sr-only">
          Ask the race engineer
        </label>
        <input
          ref={box}
          id="ask-input"
          name="question"
          // A question box, not a form field the browser should offer past entries for (they'd cover the chips)
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={2000}
          placeholder="Ask anything about Formula 1"
          className="h-[52px] min-w-0 flex-1 border border-pw-control-rule bg-pw-ground px-4 font-body text-[16px] text-pw-text placeholder:text-pw-placeholder"
        />
        <button
          type="submit"
          // Off only while an answer comes in, and it looks off then, as the chips do
          disabled={isLoading}
          aria-label="Send"
          className="group flex h-[52px] w-14 shrink-0 cursor-pointer text-pw-strong [--slant:8px] disabled:cursor-not-allowed disabled:text-pw-muted"
        >
          {/* The red face carries the slant (the board's left end only), so the button keeps its focus ring */}
          <SlantFace
            start
            className="justify-center bg-pw-red transition-colors duration-100 ease-out group-hover:bg-pw-red-text group-disabled:bg-pw-raised-2"
          >
            <Send aria-hidden="true" className="h-5 w-5" />
          </SlantFace>
        </button>
      </form>
    </div>
  );
}
