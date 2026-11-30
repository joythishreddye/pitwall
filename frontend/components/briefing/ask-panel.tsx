"use client";

import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useChat } from "@/lib/hooks/use-chat";
import { stripMarkdown } from "@/lib/format";

// The homepage keeps its own thread for the tab, apart from the chat page's
const STORAGE_KEY = "pitwall_home_ask";
// The last 4 questions and their answers
const SHOWN = 8;

/** Ask the engineer: the TRY ASKING chips, the last few answers and a question box. */
export function AskPanel({ chips }: { chips: string[] }) {
  const { messages, sendMessage, isLoading, error } = useChat({ storageKey: STORAGE_KEY });
  const [draft, setDraft] = useState("");
  const thread = useRef<HTMLDivElement>(null);
  const shown = messages.slice(-SHOWN);

  // Newest at the bottom: keep the thread scrolled to it as answers stream in
  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const ask = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || isLoading) return;
    void sendMessage(draft);
    setDraft("");
  };

  return (
    <section aria-labelledby="ask-heading" className="flex flex-col border border-f1-grid bg-f1-dark-2">
      <div className="border-b border-f1-grid px-4 py-3">
        <h2 id="ask-heading" className="font-data text-[11px] uppercase tracking-widest text-f1-text">
          Ask the engineer
        </h2>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <p className="font-data text-[11px] uppercase tracking-widest text-f1-muted">Try asking</p>
        <ul className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <li key={chip}>
              <button
                type="button"
                disabled={isLoading}
                onClick={() => void sendMessage(chip, { chip: true })}
                className="min-h-9 cursor-pointer rounded-sm border border-f1-grid px-3 text-left text-sm text-f1-text transition-colors duration-100 hover:bg-f1-dark-3 disabled:cursor-not-allowed disabled:text-f1-muted [@media(pointer:coarse)]:min-h-11"
              >
                {chip}
              </button>
            </li>
          ))}
        </ul>

        {shown.length > 0 && (
          <div
            ref={thread}
            role="log"
            aria-label="Answers"
            className="flex max-h-[280px] flex-col gap-3 overflow-y-auto border-t border-f1-grid pt-3"
          >
            {shown.map((m) =>
              m.role === "user" ? (
                <p key={m.id} className="font-data text-xs uppercase tracking-wide text-f1-cyan">
                  {m.content}
                </p>
              ) : (
                <p key={m.id} className="whitespace-pre-line text-sm leading-relaxed text-f1-text">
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
        {error && <p className="text-sm text-f1-red-text">{error}</p>}

        <form onSubmit={ask} className="flex gap-2">
          <label htmlFor="ask-input" className="sr-only">
            Ask the race engineer
          </label>
          <input
            id="ask-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={2000}
            placeholder="Ask anything about Formula 1"
            className="min-h-11 min-w-0 flex-1 rounded-sm border border-f1-grid bg-f1-dark px-3 text-sm text-f1-text placeholder:text-f1-muted"
          />
          <button
            type="submit"
            disabled={isLoading || !draft.trim()}
            aria-label="Send"
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-sm border border-f1-grid text-f1-text transition-colors duration-100 hover:bg-f1-dark-3 disabled:cursor-not-allowed disabled:text-f1-muted"
          >
            <Send aria-hidden="true" className="h-4 w-4" />
          </button>
        </form>
      </div>
    </section>
  );
}
