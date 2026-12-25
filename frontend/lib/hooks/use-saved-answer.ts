"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

/** A saved answer comes in as a live one does: the engineer transmits for this long, then a word at a time. */
const TRANSMIT_MS = 450;
const WORD_MS = 18;

export interface SavedExchange {
  id: string;
  question: string;
  answer: string;
}

/**
 * A question answered from what's saved, not by the chat. `tell` shows an exchange, `said` is what has come in so far
 * and `coming` holds until all of it has; with reduced motion it's all there at once.
 */
export function useSavedAnswer() {
  const [told, setTold] = useState<SavedExchange | null>(null);
  const [words, setWords] = useState(0);
  const parts = useMemo(() => told?.answer.match(/\S+\s*/g) ?? [], [told]);
  const coming = words < parts.length;

  useEffect(() => {
    if (!coming) return;
    const next = setTimeout(() => setWords((n) => n + 1), words ? WORD_MS : TRANSMIT_MS);
    return () => clearTimeout(next);
  }, [coming, words, told]);

  const tell = useCallback((question: string, answer: string) => {
    setTold({ id: crypto.randomUUID(), question, answer });
    setWords(matchMedia("(prefers-reduced-motion: reduce)").matches ? Infinity : 0);
  }, []);
  const clear = useCallback(() => setTold(null), []);

  return { told, said: parts.slice(0, words).join(""), coming, tell, clear };
}
