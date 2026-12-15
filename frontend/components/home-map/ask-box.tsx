"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Radio, X } from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";
import { useChat } from "@/lib/hooks/use-chat";
import { stripMarkdown } from "@/lib/format";
import { ASK_BOX_ID } from "@/lib/home";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";

/** How much the answers and the error add to the ask box now: its height less this is its height with nothing asked. */
export function answerHeight(box: Element): number {
  let h = 0;
  for (const part of box.querySelectorAll<HTMLElement>(':scope > [role="log"], :scope > [role="alert"]')) {
    h += part.offsetHeight + 8;
  }
  return h;
}

/**
 * The engineer's ask box on the homepage map: dark on the light page (data-dark keeps the shell's dark colours). It
 * answers live through the chat, only when someone asks; an empty box asks its placeholder question. A click on a
 * track fills it with that race's question. Beside a laptop's headline the answer opens upward over the map's corner
 * (the map never moves, his Dec 14 ask); Hide, or Escape, puts it away until the next question.
 */
export function AskBox({
  draft,
  onDraft,
  placeholder,
  inputRef,
}: {
  draft: string;
  onDraft: (text: string) => void;
  placeholder: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const { messages, sendMessage, isLoading, error } = useChat({ storageKey: STORAGE_KEY });
  const thread = useRef<HTMLDivElement>(null);
  // The last question and its answer
  const shown = messages.slice(-2);
  // Put away by Hide or Escape; the next question brings the answers back
  const [hidden, setHidden] = useState(false);
  const open = shown.length > 0 && !hidden;

  // A new question shows from its top: the question, then the answer's first lines as they arrive. The answers
  // don't follow the stream down, so nothing moves under the reader's eyes
  const asked = shown[0]?.id;
  useEffect(() => {
    if (thread.current) thread.current.scrollTop = 0;
  }, [asked]);

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;
    const question = draft.trim() || placeholder;
    setHidden(false);
    void sendMessage(question);
    onDraft("");
  };

  return (
    <div
      id={ASK_BOX_ID}
      data-dark=""
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) setHidden(true);
      }}
      className="scroll-mt-4 bg-map-ink px-4 pt-4 pb-4 font-body text-pw-text md:pl-[18px]"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2.5 text-[15px] text-pw-muted">
          <span aria-hidden="true" className="slant flex h-[22px] w-7 items-center justify-center bg-pw-red [--slant:5px]">
            <Radio className="h-[13px] w-[13px] text-pw-on-red" strokeWidth={2.6} />
          </span>
          Your AI race engineer
        </p>
        <div className="flex items-center gap-1">
          <Link
            href="/chat"
            className="flex min-h-11 cursor-pointer items-center text-[15px] text-pw-muted underline decoration-pw-rule underline-offset-2 transition-colors duration-100 ease-out hover:text-pw-strong"
          >
            Open the chat
          </Link>
          {open && (
            <button
              type="button"
              onClick={() => setHidden(true)}
              aria-label="Hide the answer"
              className="-mr-2.5 flex h-11 w-11 cursor-pointer items-center justify-center text-pw-muted transition-colors duration-100 ease-out hover:text-pw-strong"
            >
              <X className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div
          ref={thread}
          role="log"
          aria-label="Answers"
          aria-busy={isLoading}
          // On a short phone the answers get shorter, so the lens and its label keep their room above the box; a
          // drag at the answers' end doesn't carry on into the page. Beside a laptop's headline they open over the
          // map's corner, 260px at most (196px with an error under them)
          className={`mt-2 flex max-h-[clamp(120px,calc(100svh-620px),260px)] flex-col gap-2 overflow-y-auto overscroll-contain ${error ? "min-[760px]:max-h-[196px]" : "min-[760px]:max-h-[260px]"}`}
        >
          {shown.map((m) =>
            m.role === "user" ? (
              <p key={m.id} className="font-display text-[15px] font-bold tracking-[0.04em] text-pw-strong">
                {m.content}
              </p>
            ) : (
              <p key={m.id} className="text-[16px] leading-relaxed whitespace-pre-line text-pw-text">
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
      {error && !hidden && (
        <p role="alert" className="mt-2 text-[15px] text-pw-red-text">
          {error}
        </p>
      )}

      <form onSubmit={ask} className="mt-3 flex bg-pw-raised-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask the race engineer
        </label>
        <input
          ref={inputRef}
          id="ask-input"
          name="question"
          autoComplete="off"
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          maxLength={2000}
          placeholder={placeholder}
          className="h-[52px] min-w-0 flex-1 text-ellipsis bg-transparent px-3.5 text-[16px] text-pw-strong placeholder:text-pw-placeholder"
        />
        <button
          type="submit"
          // Marked busy while an answer comes, not disabled: a disabled button loses its focus (Chrome moves it to the
          // page), so a keyboard user would land at the top. `ask` ignores a submit while one is under way
          aria-disabled={isLoading}
          className="group flex h-[52px] shrink-0 cursor-pointer font-display text-[19px] font-extrabold tracking-[0.04em] text-pw-on-red [--slant:12px] aria-disabled:cursor-not-allowed"
        >
          <SlantFace start className="justify-center bg-pw-red pr-[26px] pl-[30px] group-aria-disabled:bg-pw-raised">
            Ask
          </SlantFace>
        </button>
      </form>
    </div>
  );
}
