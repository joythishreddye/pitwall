/** How wide words come out, worked out on a canvas: nothing on the page is laid out to find it. */
let pen: CanvasRenderingContext2D | null = null;

/** Words' width in a font written as CSS has it ("600 18px Barlow"). */
export function widthOf(text: string, font: string): number {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  pen.font = font;
  return pen.measureText(text).width;
}

/** The site's two families, by the names the build gave their files. */
export const displayFont = () => family("--font-display", "sans-serif");
export const bodyFont = () => family("--font-barlow", "sans-serif");
/** Read once: a page's fonts keep their names, and asking again as a hand moves would work its styles out each time. */
const families = new Map<string, string>();
function family(name: string, otherwise: string): string {
  const known = families.get(name) ?? getComputedStyle(document.body).getPropertyValue(name).trim();
  if (known) families.set(name, known);
  return known || otherwise;
}

/** How many lines a sentence takes in a width, broken between its words as a browser does. */
export function linesOf(text: string, width: number, font: string): number {
  let lines = 1;
  let line = "";
  for (const word of text.split(" ")) {
    const longer = line ? `${line} ${word}` : word;
    if (line && widthOf(longer, font) > width) {
      lines++;
      line = word;
    } else line = longer;
  }
  return lines;
}
