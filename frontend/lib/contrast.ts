/** WCAG 2's relative luminance of a #rrggbb colour (NaN for anything else). */
function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return Number.NaN;
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG 2's contrast ratio of two #rrggbb colours, from 1 to 21. NaN when either isn't one, so a check such as
 * `contrastRatio(a, b) >= 4.5` fails for a colour it can't read.
 */
export function contrastRatio(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * A colour that reads on `ground` at `ratio`: itself when it already does, else mixed with as little white as it takes
 * (for a dark ground: Red Bull's blue and Ferrari's red are under 4.5:1 on the homepage's night).
 */
export function liftOn(hex: string, ground: string, ratio = 4.5): string {
  if (!(contrastRatio(hex, ground) < ratio)) return hex;
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  for (let step = 1; step < 50; step++) {
    const mixed = `#${channels.map((c) => Math.round(c + ((255 - c) * step) / 50).toString(16).padStart(2, "0")).join("")}`;
    if (contrastRatio(mixed, ground) >= ratio) return mixed;
  }
  return "#ffffff";
}
