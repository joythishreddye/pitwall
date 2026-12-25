"use client";

import { useEffect, useRef } from "react";

const CHECK = "#373D43";
const EDGE = "#929CA4";
const THREAD = "rgba(230,232,232,.78)";

/** The small chequered ribbon beside the full result's title. */
export function Ribbon() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const draw = () => {
      const { width: w, height: h } = c.getBoundingClientRect();
      if (w < 2) return;
      const d = Math.min(2, window.devicePixelRatio || 1);
      c.width = w * d;
      c.height = h * d;
      const g = c.getContext("2d");
      if (!g) return;
      g.scale(d, d);
      const cols = Math.max(4, Math.round(w / (window.innerWidth <= 760 ? 11 : 13)));
      const at = (u: number, v: number) =>
        [
          w * u + Math.sin(Math.PI * u) * (v - 0.5) * -7,
          h *
            (0.5 +
              0.135 * Math.sin(u * Math.PI * 3.15 + 0.25) +
              (v - 0.5) * 0.49 * (0.88 + 0.13 * Math.cos(u * Math.PI * 4 - 0.4))),
        ] as const;
      g.fillStyle = CHECK;
      for (let row = 0; row < 3; row++)
        for (let i = row % 2; i < cols; i += 2) {
          g.beginPath();
          for (let k = 0; k <= 5; k++) g.lineTo(...at((i + k / 5) / cols, row / 3));
          for (let k = 5; k >= 0; k--) g.lineTo(...at((i + k / 5) / cols, (row + 1) / 3));
          g.fill();
        }
      g.lineWidth = 0.65;
      for (let j = -3; j <= 15; j++) {
        g.beginPath();
        for (let i = 0; i <= 180; i++) g.lineTo(...at(i / 180, j / 12));
        g.strokeStyle = j < 0 || j > 12 ? EDGE : THREAD;
        g.stroke();
      }
    };
    const watch = new ResizeObserver(draw);
    watch.observe(c);
    return () => watch.disconnect();
  }, []);
  return <canvas ref={canvas} aria-hidden="true" className="h-[46px] min-w-0 flex-1 max-[760px]:h-[41px] max-[520px]:invisible" />;
}
