/** Where everything on the scales stands, for the room there is and the season on them. No page is needed to work it out. */

/** Up to this width it's laid out for a thumb: the dial and the scales over two rows of drivers, the words above */
export const NARROW = 1180;
export const PHONE = 760;

const RAD = Math.PI / 180;
/** The needle turns this many times as far as the beam */
export const GEARED = 4;
/** Half of the dial's opening */
export const SECTOR = 50 * RAD;
/** The furthest the needle leans, and the lead at which it's half-way there */
const LEAN_MOST = 46 * RAD;
const LEAN_HALF = 45;
/** The furthest the beam tips */
export const TIP_MOST = 12.5 * RAD;
/** The room the two names over the scales take on a small screen, down to the beam */
const NAMES = 40;
/** Where the beam turns on a big screen: low enough for its ends to stay under the seasons */
const HIGH = 151;

/** The air two rows of the rail have between them, so the line under a name in the first is clear of the second's rail */
const AIR = 6;
/** The years over the scales on a big screen reach this far down */
const YEARS = 48;
/** The beam's ends move past a mark a degree, this many each way */
export const MARKS = 12;
/** How many of them stand over the beam: on a wide screen the highest would be among the years, so it has fewer. */
export const marksUp = ({ narrow, arm, pivot, scale }: Room) =>
  narrow ? MARKS : Math.min(MARKS, Math.floor(Math.asin(Math.min(1, (pivot - YEARS) / (arm + 24 * scale))) / RAD));

/** How far the needle leans for a lead, in radians: a lot for the first few points, less and less after. */
export const lean = (lead: number) => ((lead < 0 ? -1 : 1) * LEAN_MOST * Math.abs(lead)) / (Math.abs(lead) + LEAN_HALF);

/** The numbers round the dial's foot: how far outside its last arc they stand, and how big they are */
export const numbersOf = (phone: boolean) => (phone ? { out: 19, size: 12 } : { out: 26, size: 14 });
/** On a dial smaller than this they'd run into each other, so it has fewer */
const ALL_NUMBERS = 165;
const leadsOn = (last: number, phone: boolean) => (phone ? [0, 25, 100] : last < ALL_NUMBERS ? [0, 10, 50, 200] : [0, 10, 25, 50, 100, 200]);

export const clamp = (v: number, least: number, most: number) => Math.min(most, Math.max(least, v));

export interface Place {
  x: number;
  y: number;
}

export interface Room {
  width: number;
  height: number;
  narrow: boolean;
  phone: boolean;
  /** The page's gutter */
  pad: number;
  /** How many drivers hang in a row of the rail, how many rows, and how far apart they are */
  rows: number;
  per: number;
  pitch: number;
  rowHeight: number;
  /** From a driver's hook to the foot of his letters */
  hang: number;
  /** Each driver's hook on the rail */
  hooks: Place[];
  /** A driver's letters under his weight: his name where there's room, else his code */
  letters: { size: number; name: boolean };
  /** Everything's scale against a laptop's */
  scale: number;
  middle: number;
  /** The rail, the beam's pivot, and the way between them */
  rail: number;
  pivot: number;
  fall: number;
  /** Half of the beam, and the cord a weight hangs by */
  arm: number;
  cord: number;
  /** A weight on the scales: its widest and its height, one race's disc, half a point's width; and how small it is on the rail */
  weight: { width: number; height: number; disc: number; point: number; small: number };
  /** The dial: its middle, its first and last arc, one race's step, and the leads its foot has in numbers */
  dial: { y: number; first: number; last: number; step: number; leads: number[] };
}

/** What's on the scales, for the room it takes */
export interface Shape {
  drivers: number;
  races: number;
  /** The most points a weekend gave anybody */
  most: number;
  /** How far apart two neighbours on the rail have to be for their names to stay apart, in NAME_PX letters */
  names?: number;
}
/** A name on the rail is written this big, or this big where there's room */
export const NAME_PX = 13;
const NAME_BIG_PX = 15;

/**
 * The room on the scales for a season. The window is wider than the scales by its scrollbar, and it's what the page's
 * styles go by.
 */
export function roomOf(width: number, height: number, { drivers, races, most, names = 46 }: Shape, window = width): Room {
  const pad = clamp(width * 0.03, 16, 44);
  const narrow = window <= NARROW;
  const phone = window <= PHONE;
  const rows = (width - 2 * pad) / drivers < 40 ? 2 : 1;
  const per = Math.ceil(drivers / rows);
  const pitch = (width - 2 * pad) / per;
  const scale = phone ? 0.55 : narrow ? 0.8 : 1;
  // Two rows give their air from their own height, so the scales over them lose nothing
  const small = rows === 2 ? (phone ? 42 : 58) - AIR / 2 : clamp(height * 0.132, 64, 100);
  const air = rows === 2 ? AIR : 0;
  const rowHeight = small + 12 + 22 + air;
  const rail = height - rows * rowHeight + air - 2;
  const widest = clamp(width * 0.095, 62, 230);
  // In a low, wide window a long beam would leave its weights no room to hang
  const arm = narrow ? width / 2 - pad - widest / 2 + 3 : Math.min(width * 0.315, (rail - HIGH) * 1.6);
  // As far as an end of the beam goes up or down
  const rise = arm * Math.sin(LEAN_MOST / GEARED);
  // On a small screen the names stand over the beam's ends, and the highest end stays under them
  const pivot = narrow ? Math.max(46 + 45 * scale, NAMES + rise) : HIGH;
  const fall = rail - pivot;
  const cord = 26 * scale;
  const tall = fall - rise - cord - 24;
  const shrink = small / (tall + 12);
  const wide = Math.min(widest, (pitch * 0.88) / shrink);
  const off = 52.5 * scale;
  const last = Math.min(fall - off - 60, (arm - wide / 2 - (narrow ? 4 : 150)) / Math.sin(SECTOR));
  const first = last * 0.13;
  return {
    width,
    height,
    narrow,
    phone,
    pad,
    rows,
    per,
    pitch,
    rowHeight,
    hang: rowHeight - air - 2,
    hooks: Array.from({ length: drivers }, (_, i) => ({ x: pad + pitch * ((i % per) + 0.5), y: rail + Math.floor(i / per) * rowHeight })),
    letters:
      pitch < Math.max(46, names)
        ? { size: phone ? 12 : 14, name: false }
        : { size: pitch < Math.max(66, (names * NAME_BIG_PX) / NAME_PX) ? NAME_PX : NAME_BIG_PX, name: true },
    scale,
    middle: width / 2,
    rail,
    pivot,
    fall,
    arm,
    cord,
    weight: { width: wide, height: tall, disc: tall / races, point: wide / 2 / Math.max(1, most), small: shrink },
    dial: { y: pivot + off, first, last, step: (last - first) / races, leads: leadsOn(last, phone) },
  };
}
