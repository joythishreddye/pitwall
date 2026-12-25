"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { API_BASE } from "@/lib/api-client";
import { readerTimeZone } from "@/lib/time-zone";

const OFFLINE_MESSAGE =
  "Can't reach PitWall's race engineer right now. Try again.";

// What a visitor reads when an answer fails for a reason the page can't name, in the engineer's own voice:
// what happened, then what to do. Never a developer's error text.
const NO_ANSWER_MESSAGE = "My answer didn't come through. Try asking again.";
const CUT_OFF_MESSAGE = "My answer was cut off. Try asking again.";
const UNKNOWN_FAILURE_MESSAGE = "I couldn't answer that just now. Try again.";
// A 429 is a refusal for a minute (a burst) or for the day (a reader's share, the day's answers), and the page
// can't tell which (the API doesn't expose Retry-After), so the sentence promises neither
const TOO_MANY_MESSAGE = "I've had too many questions for now. Try again later.";

/**
 * A failure whose message is for the visitor: the page's own sentences (describeChatFailure, the empty stream) or
 * the API's stream error event, which the API writes as a sentence for the reader.
 */
class ChatFailure extends Error {}

/** Turn a failed chat response's status into a sentence the reader can act on. */
function describeChatFailure(status: number): string {
  if (status === 429) return TOO_MANY_MESSAGE;
  if (status >= 500) return OFFLINE_MESSAGE;
  return "That question couldn't be sent. Try rephrasing it.";
}

interface ChatSource {
  source: string;
  content: string;
}

export type KnowledgeLevel = "beginner" | "intermediate" | "expert";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ChatSource[];
  knowledgeLevel?: KnowledgeLevel;
  isStreaming?: boolean;
  timestamp: number;
}

interface SSEEvent {
  type: "sources" | "picture" | "token" | "done" | "error";
  data?: unknown;
  knowledge_level?: KnowledgeLevel;
}

const SESSION_KEY = "pitwall_chat_history";

function loadSession(key: string | null): ChatMessage[] {
  if (typeof window === "undefined" || key === null) return [];
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    // Drop any message that was still streaming when the tab navigated away
    return parsed.filter((m) => !m.isStreaming);
  } catch {
    return [];
  }
}

function saveSession(key: string | null, messages: ChatMessage[]) {
  if (typeof window === "undefined" || key === null) return;
  try {
    // Only persist completed messages
    const completed = messages.filter((m) => !m.isStreaming);
    sessionStorage.setItem(key, JSON.stringify(completed));
  } catch {
    // sessionStorage can throw if storage is full — fail silently
  }
}

// sessionStorage never notifies this hook, so the subscription does nothing.
const subscribeNever = () => () => {};

export interface UseChatOptions {
  /** Where the tab keeps its thread (sessionStorage), or null to keep none. Defaults to the chat page's. */
  storageKey?: string | null;
}

export interface SendOptions {
  /**
   * A TRY ASKING chip: sent alone, with no history, and flagged as a chip. An API that reuses chip
   * answers gives later taps the first tap's answer; one that doesn't ignores the flag.
   */
  chip?: boolean;
  /** A question and answer the page showed without the chat: they join the thread first, so this one can follow on. */
  after?: { question: string; answer: string };
  /** The race the question was asked from (a race page's), so the answer is about it. */
  race?: { season: number; round: number };
  /**
   * What a race page should draw beside the answer, as the API sent it (the page checks it against its race), or null
   * for nothing. Called once, as the answer's first words arrive: one that never begins changes no picture.
   */
  onPicture?: (picture: unknown) => void;
}

export function useChat({ storageKey = SESSION_KEY }: UseChatOptions = {}) {
  // Start with [] on both server and client so hydration always matches.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const clearError = useCallback(() => setError(null), []);

  // False on the server and during hydration, true on every render after.
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const [restored, setRestored] = useState(false);

  // Restore the tab's earlier messages on the first render after hydration.
  // A guarded state update during render runs once and needs no effect.
  if (hydrated && !restored) {
    setRestored(true);
    const stored = loadSession(storageKey);
    if (stored.length > 0) setMessages(stored);
  }

  // Persist completed messages whenever they change, but only after the
  // restore, so the empty first render can't overwrite the stored session.
  useEffect(() => {
    if (restored) saveSession(storageKey, messages);
  }, [messages, restored, storageKey]);

  const sendMessage = useCallback(
    async (content: string, { chip = false, after, race, onPicture }: SendOptions = {}) => {
      if (!content.trim() || isLoading) return;

      setError(null);

      const now = Date.now();
      const before: ChatMessage[] = after
        ? [
            { id: crypto.randomUUID(), role: "user", content: after.question, timestamp: now - 2 },
            { id: crypto.randomUUID(), role: "assistant", content: after.answer, timestamp: now - 1 },
          ]
        : [];
      const userMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: content.trim(),
        timestamp: now,
      };

      const assistantMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "",
        isStreaming: true,
        timestamp: now + 1,
      };

      setMessages((prev) => [...prev, ...before, userMessage, assistantMessage]);
      setIsLoading(true);

      // Build history from existing messages (last 3 exchanges = 6 messages); a chip goes alone
      const history = chip
        ? []
        : [...messages, ...before]
            .filter((m) => !m.isStreaming)
            .slice(-6)
            .map((m) => ({ role: m.role, content: m.content }));

      const controller = new AbortController();
      abortRef.current = controller;

      // Out here so a failure part-way through the answer can keep what already came through
      let accumulatedContent = "";
      let sources: ChatSource[] | undefined;
      let knowledgeLevel: KnowledgeLevel | undefined;
      let picture: unknown = null;

      try {
        const response = await fetch(`${API_BASE}/api/v1/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // The reader's time zone lets the race calendar give times on their clock; left out when unknown.
          // A chip is flagged only when it is one (an API that doesn't reuse chip answers ignores the flag).
          body: JSON.stringify({
            message: content.trim(),
            history,
            time_zone: readerTimeZone() ?? undefined,
            ...(chip ? { chip } : {}),
            ...(race ? { race } : {}),
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          throw new ChatFailure(describeChatFailure(response.status));
        }

        const reader = response.body?.getReader();
        if (!reader) throw new ChatFailure(NO_ANSWER_MESSAGE);

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;

            let event: SSEEvent;
            try {
              event = JSON.parse(line.slice(6));
            } catch (err) {
              console.error("SSE parse error:", line, err);
              continue;
            }

            if (event.type === "sources") {
              sources = event.data as ChatSource[];
              knowledgeLevel = event.knowledge_level;
            } else if (event.type === "picture") {
              picture = event.data;
            } else if (event.type === "token") {
              const begins = !accumulatedContent && Boolean(event.data);
              accumulatedContent += event.data as string;
              if (begins) onPicture?.(picture);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessage.id
                    ? { ...m, content: accumulatedContent, sources, knowledgeLevel, isStreaming: true }
                    : m,
                ),
              );
            } else if (event.type === "error") {
              // The API ends the stream after an error event; stop reading and fail as a refused request does,
              // so the page announces it once (its alert) rather than inside the answer
              reader.cancel().catch(() => {});
              throw new ChatFailure(
                typeof event.data === "string" && event.data ? event.data : CUT_OFF_MESSAGE,
              );
            } else if (event.type === "done") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessage.id
                    ? { ...m, content: accumulatedContent, sources, knowledgeLevel, isStreaming: false }
                    : m,
                ),
              );
            }
          }
        }

        // Ensure streaming flag is cleared even if no "done" event
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMessage.id
              ? { ...m, content: accumulatedContent || m.content, sources, knowledgeLevel, isStreaming: false }
              : m,
          ),
        );
      } catch (err) {
        if ((err as Error).name === "AbortError") return;

        // fetch() rejects with a TypeError when the API can't be reached at all; any other error's own text was
        // written for a developer, so the visitor reads a plain sentence instead
        const errorMsg =
          err instanceof TypeError
            ? OFFLINE_MESSAGE
            : err instanceof ChatFailure
              ? err.message
              : UNKNOWN_FAILURE_MESSAGE;
        setError(errorMsg);

        // The failure shows once, in the error: an answer that never started leaves the thread, and one cut off
        // part-way keeps what came through, finished
        setMessages((prev) =>
          accumulatedContent
            ? prev.map((m) =>
                m.id === assistantMessage.id
                  ? { ...m, content: accumulatedContent, sources, knowledgeLevel, isStreaming: false }
                  : m,
              )
            : prev.filter((m) => m.id !== assistantMessage.id),
        );
      } finally {
        setIsLoading(false);
        abortRef.current = null;
      }
    },
    [messages, isLoading],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  return { messages, sendMessage, isLoading, error, clearError, stop };
}
