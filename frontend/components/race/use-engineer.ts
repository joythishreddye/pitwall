"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { stripMarkdown } from "@/lib/format";
import { useChat } from "@/lib/hooks/use-chat";
import type { View } from "@/lib/race/story";
import type { Said } from "./words";

/** A question the page offers. One with an answer of its own never reaches the chat. */
export interface Offer {
  question: string;
  own?: { answer: string; view: View };
}

/** What's open on the page: one of its own answers, or a question sent to the chat. */
type Open = { id: string; question: string; own: string | null };

/** The same question however it's typed: case, spaces, curly quotes and the mark at the end don't count. */
const plain = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[?!.]+$/, "")
    .replace(/\s+/g, " ");

/**
 * The race page's engineer: the questions it offers, one at a time, and the answer on the page. `onView` draws a view
 * for an answer, or puts the race's own picture back for null. `onPicture` gets what the chat says to draw as its answer
 * begins, or null when that's nothing: until then the picture stays as it was.
 */
export function useEngineer({
  race,
  offers,
  onView,
  onPicture,
}: {
  race: { season: number; round: number };
  offers: Offer[];
  onView: (view: View | null) => void;
  onPicture?: (picture: unknown) => void;
}) {
  const [typed, setTyped] = useState("");
  const [pick, setPick] = useState(0);
  const [open, setOpen] = useState<Open | null>(null);
  const suggestionRef = useRef<HTMLButtonElement>(null);
  // Kept for the page's life only: a race page starts fresh, and the chat page has a thread of its own
  const { messages, sendMessage, isLoading, error, clearError, stop } = useChat({ storageKey: null });

  const next = () => setPick((n) => (n + 1) % offers.length);
  const send = (question: string) => {
    const after = open?.own ? { question: open.question, answer: open.own } : undefined;
    setOpen({ id: crypto.randomUUID(), question, own: null });
    void sendMessage(question, { after, race: { season: race.season, round: race.round }, onPicture });
  };
  /** Only an answer of the page's own can cut in on one that's still coming. */
  const askOffer = (offer: Offer) => {
    if (!offer.own && isLoading) return;
    setTyped("");
    if (offer === offers[pick]) next();
    if (!offer.own) {
      send(offer.question);
      return;
    }
    stop();
    clearError();
    setOpen({ id: crypto.randomUUID(), question: offer.question, own: offer.own.answer });
    onView(offer.own.view);
  };

  const failed = open !== null && open.own === null && error !== null;
  const ask = () => {
    const text = typed.trim();
    if (!text && failed) {
      if (!isLoading) send(open.question);
      return;
    }
    const offer = text ? offers.find((o) => plain(o.question) === plain(text)) : offers[pick];
    if (offer) askOffer(offer);
    else if (text && !isLoading) {
      setTyped("");
      send(text);
    }
  };

  const hide = useCallback(() => {
    stop();
    clearError();
    setOpen(null);
    setPick(0);
    onView(null);
    suggestionRef.current?.focus({ preventScroll: true });
  }, [stop, clearError, onView]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) hide();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, hide]);

  const reply = messages.at(-1);
  const said: Said | null =
    open &&
    (open.own !== null
      ? { id: open.id, question: open.question, answer: open.own, busy: false, error: null }
      : {
          id: open.id,
          question: open.question,
          answer: reply?.role === "assistant" ? stripMarkdown(reply.content) : "",
          busy: isLoading,
          error,
        });

  return {
    said,
    hide,
    box: {
      value: typed,
      offer: offers[pick]?.question ?? null,
      index: pick,
      count: offers.length,
      busy: isLoading,
      retry: failed && !typed.trim(),
      suggestionRef,
      onType: setTyped,
      onAsk: ask,
      onOffer: () => askOffer(offers[pick]),
      onNext: next,
    },
  };
}
