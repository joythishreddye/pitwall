"use client";

import { useEffect, useState, type RefObject } from "react";

/** The room a box has, and the window's width; null until the page is up in the browser. */
export interface Room {
  width: number;
  height: number;
  window: number;
}

/** Reads a box's room, again when it changes size and when a font arrives (words are measured to fit it). */
export function useRoom(box: RefObject<HTMLElement | null>): Room | null {
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom({ width: el.clientWidth, height: el.clientHeight, window: window.innerWidth });
    const watch = new ResizeObserver(read);
    watch.observe(el);
    document.fonts.addEventListener("loadingdone", read);
    return () => {
      watch.disconnect();
      document.fonts.removeEventListener("loadingdone", read);
    };
  }, [box]);
  return room;
}
