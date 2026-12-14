"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Radio } from "lucide-react";
import { SlantFace } from "@/components/ui/slant-face";
import { useChat } from "@/lib/hooks/use-chat";
import { stripMarkdown } from "@/lib/format";
import { ASK_BOX_ID } from "@/lib/home";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";

/** The most the answers and an error can add to the box beside a laptop's headline: the answers' 260px (196px with an
 * error under them, which takes the rest) and the 8px gap above them. The map keeps this room free from the start,
 * so an answer never moves it (his Dec 14 ask). */
export const ANSWER_ROOM = 268;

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
 * track fills it with that race's question.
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

  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;
    const question = draft.trim() || placeholder;
    void sendMessage(question);
    onDraft("");
  };

  return (
    <div
      id={ASK_BOX_ID}
      data-dark=""
      className="scroll-mt-4 bg-map-ink px-4 pt-4 pb-4 font-body text-pw-text md:pl-[18px]"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2.5 text-[15px] text-pw-muted">
          <span aria-hidden="true" className="slant flex h-[22px] w-7 items-center justify-center bg-pw-red [--slant:5px]">
            <Radio className="h-[13px] w-[13px] text-pw-on-red" strokeWidth={2.6} />
          </span>
          Your AI race engineer
        </p>
        <Link
          href="/chat"
          className="flex min-h-11 cursor-pointer items-center text-[15px] text-pw-muted underline decoration-pw-rule underline-offset-2 transition-colors duration-100 ease-out hover:text-pw-strong"
        >
          Open the chat
        </Link>
      </div>

      {shown.length > 0 && (
        <div
          ref={thread}
          role="log"
          aria-label="Answers"
          aria-busy={isLoading}
          // On a short phone the answers get shorter, so the lens and its label keep their room above the box; a
          // drag at the answers' end doesn't carry on into the page. Beside a laptop's headline they and an error stay
          // inside ANSWER_ROOM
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
      {error && (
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
