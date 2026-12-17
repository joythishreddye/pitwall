---
name: PitWall
look: race broadcast (option A), dark everywhere but the homepage, which is light (The homepage: the season, mapped)
status: live from the homepage build (Dec 2, 2026): the shell and the homepage follow it; the other pages are Known departures
source_of_truth: frontend/app/globals.css (tokens, the pw-* colours and font-display/font-body); this file (rules)
colors:
  surface:
    ground: "#0A0B0F"      # page background, the top bar
    panel: "#13151B"       # panels: the engineer's, the standings, the next race
    raised: "#1A1D25"      # raised rows, the open news line, selected
    raised-2: "#1F232C"    # a row inside a raised panel
    hover: "#181B22"       # a line's hover
    chip-hover: "#2A2F3A"  # a chip's hover (its text turns white)
    rule: "#272B35"        # 1px borders, dividers, section rules
    control-rule: "#343946" # 1px border of outline buttons (the phone's Menu)
  text:                    # contrast on ground, then on panel
    strong: "#FFFFFF"      # hero names, the active nav item, text on red
    text: "#F4F5F7"        # 18.03:1, 16.73:1
    secondary: "#D5D8DE"   # standfirst, quotes, chips; 13.77:1, 12.78:1
    meta: "#C9CDD5"        # the hero's meta line; 12.34:1
    muted: "#A1A7B3"       # labels, captions, "via" lines; 8.14:1, 7.55:1, 5.55:1 on chip-hover
    placeholder: "#8A909C" # input placeholders only; 6.13:1
    red-text: "#FF5C6C"    # small red text (LIGHTS OUT IN); 6.56:1, 6.08:1
  signal:
    red: "#D9001B"         # brand: the ASK button, filled tags, the active nav underline; 3.71:1, never small text; white on it 5.29:1
    news: "#F2B33D"        # NEWS labels, the news day's subline; 10.58:1
    title: "#27F4D2"       # championship lines (TITLE, TEAMS, CONSTRUCTORS), the CHAMPION badge; 14.01:1 (open question 2)
    timing:                # carried over unchanged: no board shows timing yet
      purple: "#A855F7"    # overall fastest
      green: "#00FF00"     # personal best, gaining
      yellow: "#FFED00"    # yellow flag, caution
      orange: "#FF6B00"    # safety car, pit stops
  team:                    # unchanged values; contrast as text on panel in brackets
    red-bull: "#3671C6"    # 3.77, large text only
    mercedes: "#27F4D2"    # 13.00
    ferrari: "#E8002D"     # 3.88, large text only
    mclaren: "#FF8000"     # 7.25
    aston-martin: "#229971"
    alpine: "#FF87BC"
    williams: "#64C4FF"
    rb: "#6692FF"
    sauber: "#52E252"
    haas: "#B6BABD"
    audi: "#BB0022"        # never text
    cadillac: "#FFFFFF"
  team-dark:               # the dark end of a team's face-tile gradient: four from the boards, the rest each channel at 48%
    mercedes: "#0A6B5D"
    mclaren: "#8A3D00"
    ferrari: "#6E0016"
    red-bull: "#1B3766"
    aston-martin: "#104936"
    alpine: "#7A415A"
    williams: "#305E7A"
    rb: "#31467A"
    sauber: "#276C27"
    haas: "#57595B"
    audi: "#5A0010"
    cadillac: "#7A7A7A"
typography:
  display: { family: Barlow Condensed, weights: [500, 600, 700, 800], italic: [600, 700, 800] }
  body: { family: Barlow, weights: [400, 500, 600, 700], italic: [500] }
  numbers: { family: Barlow Condensed, numerals: "tabular (font-variant-numeric: tabular-nums)" }
  desktop: { label: 13-14px, caption: 14px, body: 15-18px, section: 20px, row-name: 28px, title: 48px, hero: "clamp(72px, 10.8vw, 156px)", hero-sub: "clamp(40px, 5.6vw, 80px)" }
  phone: { label: 12-13px, caption: 13px, body: 15-16px, section: 17px, title: 40px, hero: 58px, hero-sub: 38px }
  minimum: { desktop-and-tablet: 13px, phone: 12px }
shapes:
  panel: square            # no radius on panels, rows, tables or tiles
  control: slanted         # buttons, chips, tags: clip-path polygon(Npx 0, 100% 0, calc(100% - Npx) 100%, 0 100%), N = 6 to 10px by size; on a link or button the clip goes on its face inside it (SlantFace), since clip-path would clip its focus ring
  round: 50%               # dots, avatars and markers only
spacing: { base: 4px, page-gutter: { desktop: 40px, phone: 16px }, panel-padding: 24px, max-width: 1440px }
motion:
  library: GSAP (frontend/lib/gsap.ts), inside useGSAP with a scope ref
  settled_within: 400ms of the content appearing
  hover: 100ms ease-out (CSS)
  eases: [pitwall-accel, pitwall-brake, pitwall-pulse]
breakpoints: { phone: "< 768px", tablet: 768px, desktop: 1440px }
---

# PitWall design (option A, the race broadcast)

PitWall looks like a race broadcast's graphics: a near-black ground, tall italic condensed type, team colour in big
slanted slabs, driver photos, and numbers you can read from across the room. The AI race engineer is the voice of
the page ("TEAM RADIO"), and every section answers one question a fan has today. It's still data first: a slab of
team colour marks whose story it is, and a big number is a real result. When in doubt, ask "would this look at
home in the graphics of a race broadcast, without copying anyone's?"

One look for every page. The homepage is built to it first (Joythish's pick, Nov 30, from the option A canvas);
the other pages move to it when each is rebuilt, and until then they're listed under Known departures.

This file is the one design source. `frontend/design-system/MASTER.md` and `.claude/rules/design.md` point here.
Tokens move to `frontend/app/globals.css` (`@theme`) in the homepage build; use the Tailwind classes made from
them, never raw hex in components. Team colours come from `lib/constants/teams.ts`.

## Do
- **One story per section, said once.** (The hero rules here were the briefing homepage's, retired Dec 13; the
  homepage now follows The homepage: the season, mapped.) The hero holds the day's top story; no other section repeats it (the
  podium sits in the hero after a race, so the engineer's lines say what no panel shows).
- **Type does the work.** Headings, labels, buttons, nav and numbers in Barlow Condensed; prose, lines, names in
  lists and captions in Barlow. Headings and buttons are italic 700 or 800; labels are upright 600 or 700 with
  letter spacing 0.06 to 0.14em, written in capitals in the source text (no `text-transform` on prose).
- **Numbers in Barlow Condensed with tabular numerals,** everywhere a number sits in a column, counts down or
  can change: lap times, gaps, points, positions, countdowns, stats.
- **Formats:** lap times to 3 decimals (`1:23.456`), race gaps and deltas with a sign (`+31.476s`, `+0.123`),
  points behind with a minus sign (`−111`, U+2212), points as integers (`427`), positions as `P1` in prose and as
  a bare numeral in a position column.
- **Deltas and position changes:** green when gaining, `red-text` when losing, with a sign or a triangle.
- **Elevation by surface step and rule,** never shadows: `ground`, then `panel`, then `raised`, each edged with a
  1px `rule`. A section opens with a 1px top rule and its title (20px italic 700, letter spacing 0.06em) with a
  muted subtitle (14px 600) beside or under it.
- **Team colour carries the story's owner:** the hero's slab, the face tiles behind driver photos (a 160deg
  gradient from the team colour to its `team-dark`), and a dot or bar on rows. Team colour as text only where it
  passes: Red Bull and Ferrari only as large text (24px, or 18.66px bold); Audi never. Where a team's colour can't
  be text at that size, the text takes `strong` and the colour goes on the slab, the tile or a bar.
- **The engineer's lines** each carry a category label (14px 700, letter spacing 0.14em): RESULT, LAST YEAR,
  NEXT RACE, CLIMBER and OUT in `muted`, championship lines in `title`, news in `news` with its age (NEWS · 2 H
  AGO). OUT's icon, where no driver's face leads the line, is `red-text`. The line
  itself is Barlow 18px 600 in `text`, one sentence. A news line names its outlet ("via Motorsport.com", 14px
  muted) and opens to the outlet's summary in quotes, a filled READ AT button and "Ask about this".
- **Small red text uses `red-text`** (#FF5C6C). `red` (#D9001B) is for fills, the active underline and tags.
- **Timing colours follow the broadcast:** purple the overall fastest, green a personal best, yellow a flag.
  Purple text sits on `ground` or `panel` only (4.97:1 and 4.61:1; it's 4.26:1 on `raised`); elsewhere it's a
  purple badge with `ground` text.
- **Tyres:** red soft, yellow medium, white hard, green intermediate, blue wet, as dots or tags.
- **Tables:** sticky header, rows 48 to 64px with a 1px `rule` between them (a homepage table stretched to end level
  with TEAM RADIO's column shares the extra height among its rows), the leader's position in a filled tile (`ground`
  text on white), names as a 24px code over a 15px muted full name.
- **Empty and error states say why and what's coming,** never just "No data".
- **The engineer says only what the data shows.** No guessed reasons, no hype. A reason from the news names the
  outlet. If the data can't answer, say so.
- **Accessibility:** text at least 4.5:1 (3:1 for large text); a visible focus ring, 2px solid white with a 2px
  offset (the boards turn off the browser's outline, so the build must add it); touch targets at least 44px on
  every pointer (the boards size every control to 44px or more); `cursor-pointer` on everything clickable;
  `prefers-reduced-motion` respected (`respectsReducedMotion()` in `lib/gsap.ts`).

## Don't
- **No text under 13px on desktop and tablet, or under 12px on a phone.** (Three 11px countdown labels on the
  after-race phone board go up to 12px in the build.)
- **No LIVE label or pulsing live dot outside a session.** "LIVE" means an F1 session is running now, from the
  session times (the LIVE nav item is a link to the Live page, not a status label). Outside one, show the next session or nothing. The homepage's race week takes its tags from the
  briefing, which holds until its `validUntil`: from then until a newer briefing arrives, LIVE and NEXT drop out,
  "Race under way" or "Results soon" reads UPDATING, and so does THIS WEEKEND. DONE, the times and the countdown stay.
  A briefing already past its `validUntil` when the page starts from it reads UPDATING from the first paint.
- **No text still fading in or counting up 400ms after it appears.** Entrances (stagger included) finish within
  300ms; counters show the value on load and animate only when the value changes (150ms). The UI check reads
  contrast 400ms after load, and half-faded text fails it. (The homepage's exceptions, a chart's lines and the
  engineer's line, are under Motion and The homepage.)
- No corner radius on panels, rows or tiles; controls get slanted ends, not rounded ones (the question box's send
  button slants its left end only, flush with the panel's edge, as option A's board draws it); `50%` only for dots,
  avatars and markers.
- No shadows for elevation, no glassmorphism or `backdrop-blur`. Gradients only in three places: the hero's team
  slab (with its thin diagonal stripes), the face tiles, and the photo's fade into the ground.
- **One outlined numeral at most per page, on a hero only (the map homepage has none)** (the winner's 1, or a quote mark on a news
  day): 2px white stroke at 20 to 30% opacity, no fill, `aria-hidden`. It's a shape, not text, like a team slab.
  No other faded or watermark text (open question 4).
- No spring, bounce or overshoot; no hover scale on cards; never animate `width`, `height`, `top` or `left`.
- No splash screens or marketing copy. One hero, the homepage's; other pages open with a page head (open
  question 1). No emoji icons (Lucide-style line icons, 16 to 20px, stroke 2, `currentColor`); no light mode, except the homepage, light top
  to bottom (The homepage: the season, mapped).
- No official F1 or FIA branding, logos or broadcast graphics copied from anyone; the pillar is "Academy", never
  "F1 Academy".

## Motion
- **GSAP is the only animation library in use.** Import from `@/lib/gsap`; call it only inside
  `useGSAP(() => {...}, { scope: ref })`. Eases: `pitwall-accel` (entrance), `pitwall-brake` (exit),
  `pitwall-pulse` (status).
- Durations: entrance 300ms, hover and focus 100ms (CSS), data update 150ms, a circuit outline drawing in 1.8 to
  3.5s (a line, not text). Stagger at most 50ms per item.
- Hovers: a line's background to `hover`, a chip's to `chip-hover` with white text, a nav item's text to white.
- The boards are still pictures. The homepage map moves. Its entrance (the craft pass, Dec 14, and round 4's "the
  night first", B1: the lens used to open at about 3.4s, at the edge of the eye, after everything else; `ENTRANCE` in
  `lib/season-map.ts`): at 150ms the lens opens on its race (the parked race, or the off-season's last race run; on a
  phone the first track, where the scroll starts), one dark disc growing from its middle with its rim riding the edge,
  so no plate shows round it; its label comes up as it lands and the ask box's red radio chip keys up once (a red flash
  running out from it, 720ms). Each outline draws in once (0.8s), outward from the lens's track, the nearest first,
  25ms apart, so a 23-race season is drawn by about 1.35s (it took 2.3s, in round order, till round 4); 450ms after a
  line starts, its rings ripple out from it, innermost first, 50ms apart (260ms each),
  and a ping as faint as the widest runs out past it and fades (640ms), a radio call like the brand's mark; from 1.4s the engineer's
  line types in while its driver's wins light, and the lens holds its race, label and all, till 1.5s after the line
  ends and six seconds more (about 10.7s: round 5's last fixes, critic 5's #5: the tour's first step, the wrap to round
  1, came as the entrance settled, so the lens shut as soon as it had formed) before the off-season's tour moves on. A
  mouse over the tracks, a click, a key, a race name in an answer or a phone's scroll moves the lens at
  once where it points. Then the lens glides after the mouse (or the scroll on a phone) and settles on a track, and in the
  off-season it tours the map every 3.5s while the mouse is away. The lens moves on a critically damped spring (stiffness 12 a
  second, 30 on a phone, where it follows the scroll): it starts gently and lands without overshoot. Its label fades
  out while it travels faster than 420px a second and back once it slows (out ~90ms, in ~180ms), and swaps only while
  unseen, so names never flicker past. It comes in only once the iris is whole, so no line is cut at the rim as the
  lens opens (critic 5's #6). The keyboard's focus lands at once, label and all (nothing trails the keys); the tour's
  wrap from the last round to the first fades the label out, then closes the iris, moves the lens and opens it again (no
  grey ghost of a fading lens, no label sliced by a shrinking rim). Under the lens the track
  it's on brightens and its neighbours dim (150ms). The races an answer names light up (300ms, 80ms apart) while every
  other track's rings and line fade back to 30% (300ms), and on a laptop the lens glides to the first race it names and
  stays there till the answer is put away (round 5's last fixes, critic 5's #3: the lens labelled the race the tour had
  stopped on, beside an answer about another; the reader's mouse, a race name pointed at and a click's question still
  come first, and it offers no question in the field); the ask box's offer fades in (180ms; the page's own offer, coming in with the season, shows at once). A click pays off in
  three beats: its question types into the field line by line
  (200ms in 10 steps, then the second line in 160ms, 8 steps: the craft pass, round 3), a red line sweeps under the
  field (300ms, then fades), and the lens's ring and the ask box's edge flash red once together (520ms). While the
  engineer thinks, from the ask till the answer's first words, the lens's rim pulses red in time with the equalizer
  (1s each way), so the map waits with it (round 4, critic 3's B5), as long as the answer is open: Hide or Escape puts
  the answer away and stills the rim, though Ask's equalizer carries on (the guidelines review, round 4); the
  keyboard's focus on a track holds the click's
  red rim on the lens, 2px, while it stays and the lens is still on that track (its button is unseen; the lens is its
  focus ring: round 4, B6; a mouse or a race name that moves the lens elsewhere takes the rim with it). Under reduced
  motion nothing draws in, ripples, glides or tours: the rings and the lens are there from the first frame, the lens
  jumps where it's sent, the named races fade in together, nothing types in, sweeps, flashes or keys up, and the
  thinking rim holds steady.
- **Motion (`motion/react`) is installed but unused.** Don't add page transitions or `whileHover` with it; new
  motion goes in GSAP.

## The shell
- **Desktop and tablet (from the width where it fits):** a top bar, 64px tall, on `ground` with a 1px `rule` under it, inside the
  1440px column with a 40px gutter:
  - the wordmark: a red slanted tile (40 by 30px) holding a white radio icon, then PITWALL in Barlow Condensed
    800 italic, 28px, letter spacing 0.02em;
  - 7 nav items: HOME, STANDINGS, RACES, DRIVERS, PREDICTIONS, LIVE, ACADEMY, in Barlow Condensed 600, 17px,
    letter spacing 0.07em, `muted`; the active one in white with a 3px `red` underline;
  - the red ASK THE ENGINEER button at the right end (slanted, 18px 700 italic, white): it opens the engineer,
    and replaces the old Chat nav item. On the homepage it's an outline button instead (a 1px `control-rule` edge,
    a `panel` face, `strong` text and a `red-text` mic), so the ask box's red Ask is the page's one red control.
- **Phone, and any width where the full bar doesn't fit:** a top bar with the wordmark (24px), a 44px Menu button
  (1px `control-rule` border) and a 44px red ASK button. The full bar needs 1080px with its gutters (measured at
  the build), so it shows from 1100px and tablets take this bar. The Menu opens a panel under the bar with the 7
  items (48px rows, the active one with a 3px `red` bar on its left); Escape or a link closes it. On the homepage
  ASK jumps to the engineer's question box; on other pages it opens Chat.
  There's no bottom tab bar (open question 3).
- **On the homepage the shell is light** (`map-chalk` ground, `map-ink` text, a lighter rule); the phone bar's red
  ASK keeps white text (`pw-on-red`). Every other page keeps the dark shell.
- **A page that fills the window under the bar** (Chat) sizes itself by `--pw-header-h` (globals.css: 61px, 65px
  from 1100px, each bar with its rule), never a number of its own.
- **Footer:** one line in Barlow 13px `muted`: "Unofficial fan project. Not affiliated with Formula 1, the FIA or
  Formula One Management", then the data credits, whose links meet the 44px target (padding, not bigger text).
- The sidebar, the breadcrumb bar and the phone tab bar retire with the old shell, on every page at once (the
  shell is shared), so the shell moves in the homepage build.

## The homepage: the season, mapped (Dec 13, his pick of the three directions)
The homepage is one picture: the season's tracks on a light page, a round night lens that shows each race
underneath, one headline, one line and the engineer's ask box (his lean-text rule: no briefing lines, tables or
next-race panel here; they live on their own pages). Source: `components/home-map/`, the plain parts in
`lib/season-map.ts`.
- **Light page, dark site.** The homepage is light top to bottom, the top bar and footer included, on `/` only
  (`data-home-map` turns the shell's `pw-*` colours light in `globals.css`); every other page stays dark until its
  own redesign. Its own colours are the `map-*` tokens: `map-chalk` #E6E8E8 (the page), `map-ink` #15171B (lines,
  headline, the ask box), `map-soft` #4A5058 (the line under the headline), `map-line` #A3A9B0 (the contour rings),
  `map-night` #0D0F13 (the lens) and `map-night-text` #AEB4BB (small text in the lens). The ask box stays dark
  (`data-dark` keeps the shell's dark values inside it), so its focus ring is white; elsewhere on `/` it's ink. On `/`
  the full top bar's 7 nav items sit 28px apart, each link's own 14px padding a side, so every gap is the same and
  every link a 44px target, with the active one's 3px `red` underline under its words (the craft pass, round 2);
  every other page keeps The shell's nav until its own redesign.
- **The tracks.** Every race of the season, outlines from `lib/constants/circuits.ts` (licences in
  DATA_LICENSE.md), each centred by its own outline and turned a few degrees so it reads as a map. Each sits in
  four thin contour rings (`map-line`), each fainter the further out (40%, 60%, 80%, full), so the field reads as one
  surface; three (40%, 70%, full) where four would sit under 2.8px apart, tracks under about 78px tall (1280x800 and
  smaller), where a fourth turned small tracks into fuzz. The cut sits about 10% from every laptop window's tracks, so
  no state or late data flips the count (the craft pass, round 5, after critic 4: five full-strength rings made each
  track a badge; `contourRings` in lib/season-map.ts). The line itself is `map-ink`, 2.2px at the median scale, so
  every track's rings look the same. Laptop: a grid fitted to the window from under the top
  bar down to the words, on fixed columns in round order, each track centred in its column, so the columns line up
  from row to row (round 5: justified rows zigzagged). Every track has one visual size, the same diagonal, as big as
  the median track's room allows; a track whose room can't hold that (74% of its column's width, 60% of the row
  pitch) is as big as its room (round 5: fitted to its cell, a flat track came out twice a tall thin one's size).
  The columns are the fewest that hold the tracks in their rows, so the last row is short by less than one a row (8,
  8 and 7 at every laptop size from 1280 to 1910; 10, 10 and 3 left a hole over the ask box at 1910x950). The columns
  start at the band's 40px padding (from 1000px wide; under that 4% of the width), or further in when a lens slid in
  from the window's side needs it to keep a row's first or last track whole, and the short last row sits centred
  under the full ones, as the band under it is (round
  2 lined it up with the headline's left edge, which round 5's centred band took away). The rows sit as far
  apart as the room allows once every lens holds its track. His Dec 13 look kept a lens off the rows above and below
  (more room between rows, not a smaller lens); a lens that holds its label too can't keep that in three rows (the
  next row clear would need rows about 240px apart at 1440x900, where three rows get 170), so since round 2 an open
  lens reaches into the next row, whose tracks sit back at 30% in its night. Under 1100px the last row comes down
  to the headline's capitals, a one-line headline's spare line included; from 1100px to the top of the band the
  headline and the ask box sit in (the room an open answer fills), across its whole width, so where they sit never
  moves the map. An answer never moves the map (his Dec 14 ask): on a laptop it takes the headline's
  place (below), and on a tablet the page grows below the ask box. Under 760px: one zigzag column you scroll through.
- **The lens** (rebuilt in the craft pass, Dec 14; round 2 made it hold its track and label as one). One size for
  the window and the point of the year. On a laptop the track and its label are one stack centred in the lens, 8px
  apart: the label under its track, or over it on the last row, so it never sits on the track it names (round 2: a
  pad under the words cut the lit track, and a lens clamped at the window's edge lost its track at the rim). The
  radius is the smallest that holds every stack it may show in that state, the track's magnified box 6px inside the
  glass and each line of the label 5px (measured once from unseen copies, after the fonts arrive); a long race name
  shrinks to 82% at most first, so one name doesn't make every lens bigger. On a phone it's the grid's circle or,
  when a label needs more, the smallest that fits every label. Never more than 190px, or than the room between the
  top bar and the words allows; where either cap binds before the lens holds the biggest stack (190px on a 2560x1440
  screen), the tracks shrink until it does. It shows the same map at night, magnified about its centre so it reads as
  glass: 1.3x on a laptop or tablet (his pick, Dec 16, from real shots of 1.12x, 1.3x and 1.6x: 1.12x barely read as
  a lens, and critic 4's 1.6x took the map's tracks from 97 to 85px and the paper under the last row from 72 to 98px
  at 1440x900; 1.3x: 92 and 83px), 1.12x on a phone, where more would push its track past the lens's edge. Only the
  track it's on is bright (its line in the winner's team colour with a bloom and a white core, the rings faint in that
  colour); its neighbours sit at 30% with no bloom. The lit track's outer rings and bloom reach past the 8px gap
  under the label's nearest line, and a tall track in the next row may reach its last; the label's plate (below)
  hides both under the words, and the words' night halo (a 2 to 14px night text shadow) softens its edges. The glass (`map-lens-glass`): a floodlit middle in `map-dusk`
  #1C2638, a darker rim, a shadow inside its top edge and a faint light at its foot; its edge is a 1.5px white rim with
  the map running right up to it, and nothing casts a shadow on the page, so it reads as a window cut into the map, not
  a disc laid on it (the craft pass, round 3: the ink ring and its drop shadow made a puck; hard steps in the rim's
  fill, not a second gradient). It keeps 24px of air from the top bar, the headline's capitals (or the answer's surface in
  their place) and the ask box, measured round the circle, and 12px from the window's sides. On a laptop the rows and the
  grid's edges are placed so a lens on its track is never pushed off it; on a phone it slides in from the window's
  sides, and up from the resting ask box on a short phone's first screen (360x780: the craft pass, round 3), its track
  off-centre.
  The label is always inside the lens, never a caption (his Dec 13 look, the mockup's rule): Round n (13px 500,
  `map-night-text`), the race shortened to "GP" (24px 800 Barlow Condensed, white) and the winner: a 3px tick in the
  team's colour (F1's own graphics), the surname in white, ", Team" in `map-night-text` (15px), with a soft night
  halo round the words, over a plate at every size (round 5, critic 4: on a laptop the neighbours' faded lines ran
  behind the letters, and a phone's hard `map-night` pad cut its track like a sticker): the night with the glass's
  own light lined up over it (`map-lens-plate`), so it hides the map's lines under the words without showing as a
  box, solid under the text and fading out across the label's 8px side padding and 6px past its top and foot (on a
  laptop it ends inside the 8px gap to the track; on a phone, where the label sits on its own lit track, it reaches
  16px past the label all round and fades over that, so the neon fades out towards the words instead of stopping on a
  straight edge: critic 5's #9), clipped to the lens. On a phone the label's top is
  `min(0.36r, 0.84r - height)` under the centre (his option A); when it would reach the sticky ask box (raised by an
  answer), it turns over the centre. A race not yet run is grey with "Coming up, 6 Dec" (no leading zero on the homepage). No winner's grid place (his Dec 13 answer 6). The lens's glass (and
  the label's plate, which repeats its light) is the homepage's one gradient beyond the three DESIGN.md allows
  elsewhere.
- **While the season loads** (the craft pass, Dec 14: it was a blank grey page), the page keeps its frame from the
  first paint: the words' room (the headline and line come up, 220ms, as the map starts to draw) and the ask box, which
  needs no season data ("Ask anything about Formula 1", which an empty Ask doesn't send; from 1100px the headline's
  room holds the off-season headline's width, so in the off-season the box doesn't move when the words come; else it
  moves once, by half the width the words differ by: at 1440 about 77px left in race week ("this Sunday."), after a
  race 12px left ("Verstappen wins") to 49px ("Antonelli wins") on the saved briefings, more for a shorter name, and
  about 52px right while a result is due ("Las Vegas: the result")), with LOADING THE SEASON and
  its red scan line in the map's place. A load that fails shows its notice there, the ask box still up.
- **The year's three states** (the briefing's `picture.kind`): the off-season tours the map; race week parks the lens
  on the next race, its line white in the lens (red is the page's action colour, and a red track reads as a Ferrari
  win) and the label counting down ("Lights out in 3d 01:00:00"); after a race the lens parks on it, the track in the
  winner's colour (on the day map in the team's darker shade, so it reads on the light page) and the podium in the
  label as a timing tower: place, team tick and surname in line. On a phone the parked race is first in the column.
- **Moving and asking (no doors, his Dec 13 look).** The lens follows the mouse only over the tracks (their box,
  24px round it); below them, over the headline or the ask box, the mouse is a plain pointer and the lens goes back
  (the tour, or the parked race). Over a track the mouse is a hand. A mouse resting 300ms settles the lens on the
  nearest track; it holds while the mouse is inside it or within 1.6 radii and still nearest its track, so a
  neighbouring track still takes over. A click (a tap) on a track fills the ask box with that race's question and
  focuses it, without sending it, and pays off where the eye is (the craft pass, round 2): the lens's ring flashes red
  once (a 1.5px red ring, no glow) and the ask box's edge with it (2px), the question types into the field line by
  line (360ms; the field holds it whole from the start, so Enter mid-way asks all of it), and the label's round line reads "↵ Enter to ask" (white, the glyph in
  `red-text` at its dark value #FF5C6C, in the round's place, so the label and the lens keep their size; "Tap Ask to
  send" on a touch screen, Ask in `red-text`) until the reader types, asks or points at another track.
  Meanwhile the lens waits on that track: the mouse leaving for the ask box doesn't send it home or on its tour.
  Under reduced motion nothing flashes or types in; the words are there at once. The race's page is reached from
  Races in the top bar.
  Every track is a button in a visually hidden list, named "Round 5, Canadian Grand Prix: won by Antonelli,
  Mercedes": focus moves the lens to it, Enter fills the ask box the same way, Tab goes on to the next track. Each
  unseen button sits on its own track (hidden by opacity, never a clip), and on a phone a focused track is scrolled
  into the middle of the room above the ask box.
- **The engineer points back** (the craft pass, Dec 14). While an answer is open, the races it names are lit on the
  map, in the page's own strokes, as a win settles: a thin glow in the race's colour (its winner's team, grey for a
  race not yet run; 25%, 4.5 line widths) under a heavier line in the team's darker shade (ink for a race to come; 1.7
  line widths), fading in over 300ms in the order it names them (80ms apart once the answer is whole, each as it comes
  while it streams) and out over 200ms when the answer is put away. Round 2 turned each track's silhouette to the
  lens's night with a feathered edge; critic 4 read those as dark smudges on a page drawn in hairlines (round 5). No
  small lens round each either: six circles made the lens just one of many. The race names in the answer (the race, "X GP", its place, city, country and circuit, and the
  names fans use, such as Interlagos or COTA; never a nationality on its own, which also describes drivers, nor a name
  two of the season's races share, such as Spain) are underlined 2px in the winner's team colour (grey for a race not
  run; the answer sits on the box's dark material at every size). A mouse over one, keyboard focus or a tap sends the lens to
  its track and holds it there; on a phone the page scrolls the track into view. Leaving lets the lens go.
- **Words.** The headline in Barlow Condensed 800 (`clamp(52px, 7vw, 108px)`, 50px on a phone; from 1100px a size
  down, `clamp(56px, 5.6vw, 88px)`: 80.6px at 1440, so the engineer's line is the second thing read: the craft pass,
  round 3, S1), line height 0.94 in plain ink; its room is two lines plus 0.13em for the last line's descenders, and
  from 1100px it's set in two lines, split where the longer is shortest (never after a word that leads into the next,
  such as "the" or "this", a tie going to a break after a comma or colon: "The 2026 season," over "track by track."),
  as wide as its longer line (at most 8.75em), its capitals level with the ask box's top and its words ending 48px left
  of the box (round 5). Race week's two longest wordings, "checking for the latest." and "the result is coming in.",
  reach 8.48em for a long place ("United States: checking"), so they keep two lines from 1280px; under it they can take
  three, never taller than the ask box, so the band under the map keeps its height (round 5's guidelines review). One
  line, the engineer's (the craft pass, round 2, his yes Dec 15), wrapped pretty: on a phone and a tablet in Barlow
  17px 500 `map-soft` (15px on a phone) 10px under the headline (16 to 20px from its descenders to the line's
  capitals); from 1100px inside the ask box, under its header, at speech size (Barlow 500 `clamp(21px, 1.75vw, 30px)`,
  white, two lines at every laptop size), so the line and the box read as one speaker (round 3, S1). The name of the
  driver whose wins it lights is set in their team's colour (the darker shade on the light page), the map's key (round
  3, S3), where that colour reads as text at the line's size, 4.5:1 on its ground (round 4: Red Bull's, Ferrari's and
  Audi's colours stay off the box, Cadillac's shade off the page; the name keeps the line's colour there). Under the headline it starts with the radio chip (the ask box's, a size down); in the box the box's own chip
  is its tag. Then the briefing's first line that doesn't repeat the headline (the off-season's CHAMPION line, else its
  TITLE line), then an invitation that says what a click asks (round 3, S5: "it" pointed at the title while a click
  asks about a race). In race week and after a race it names the race the lens parks on, as the field's offer does:
  "Click the Abu Dhabi GP to ask me what to expect." before it, "…to ask me how it was won." after. Else any track:
  "Click any track to ask me how that race was won." once every track has a winner, "…to ask me about that race."
  before ("Tap" on a phone or a tablet without a fine pointer). Two lines in the box at every laptop size. From
  1100px, while an answer is open beside the box, the line keeps its room unseen and a smaller line (Barlow 500, 17px,
  `pw-muted`) at the foot of that room, just over the field, says what's next ("Ask me more, or click another
  track."), so the box keeps its height and its room isn't a dead band (round 3, U5; round 5: at the line's size and
  top it sat level with the answer's first line and read as a second answer). It waits till the answer is in: beside
  a waiting or failed answer it said two things at once (round 4, critic 4). Screen readers hear the line whole, as "Your AI race engineer: …".
  Off-season "The 2026 season, track by track." over "Antonelli is the 2026 champion. Click any track to ask me how
  that race was won."; race week "Abu Dhabi, this Sunday." over its TITLE line ("Antonelli is champion: 111 points
  clear. Click the Abu Dhabi GP to ask me what to expect."); after a race the briefing's title ("Verstappen wins in
  Abu Dhabi.", no winner's grid place) over its TITLE line and "Click the Abu Dhabi GP to ask me how it was won." Past the briefing's validUntil with no fresh one, race week stops saying the race is on
  ("Abu Dhabi: checking for the latest.", the lens "Checking for the latest").
- **The engineer's line is the one text that settles after 400ms.** It types in once from 1.4s, 45 characters a
  second, its chip keying up with the first word, over an unseen copy that holds its room (screen readers get it
  whole), as the races its driver won light
  in round order: a glow in the team's colour settling into a heavier line in its darker shade (the calendar's
  winner its line names; none when it names no winner, or two it can't tell apart). While an answer lights its races
  the wins step back to plain ink (300ms), so only the answer's races glow, and they come back when it's put away,
  without the entrance (the craft pass, round 3, S3). The lens is open before it starts (round 4, B1), and goes at
  once where the reader points. Under reduced motion it's all there at once.
- **The ask box,** from 1100px beside the headline as one unit, centred in the band under the map so the blank paper
  splits evenly on both sides (round 5, his pick "B centred": at 1440, 117px each side in the off-season and 193px in
  race week), growing with the window (`clamp(540px, 40vw, 780px)`: 576px at 1440, 764px
  at 1910; it stayed 540px at every laptop size until round 3, S1), the headline's cell stretched to its height so the
  map runs down to one even band; under the words on tablets, sticky at the foot on a phone: YOUR AI RACE ENGINEER
  (Barlow Condensed 700 italic, 18px, white, after the red radio chip), "Open the chat" (to `/chat`), from 1100px the
  engineer's line (above; unseen while an answer is open, its room kept, so the box never changes height) and a
  question field two lines tall whatever it offers (19px, 17px on a phone), so the box never changes height under a
  moving lens, one line of it on the field's middle, level with Ask's word, two filling it (round 3, L5; on a phone a
  race's question is offered in short, "What should I know before the Abu Dhabi GP?", two lines at 360px for every
  race on the calendar, while its placeholder, an empty Ask and a tap's fill keep the year: round 5;
  as a last resort an offer needing a third line ends at the second with an ellipsis, nothing under it), with a red
  slanted Ask as tall as the field (its slant 17px, 16px on a phone: the same angle at that
  height, past the 6 to 10px of the shell's smaller controls). It offers a question an empty
  Ask sends: the briefing's first in the off-season, the parked race's own in race week and after a race ("How did
  Verstappen win the 2026 Abu Dhabi GP?", one step past what the headline says; a track's question names its race as
  the lens does, so it fits the field's line on a laptop, and the field wraps pretty, so a longer one never leaves its
  last word alone on the second line: critic 5's #16, "…Grand / Prix?"). With an answer open it offers
  "Ask a follow-up", which an empty Ask doesn't send. Over both, it offers the question of the track the reader points
  at (the mouse resting on it, keyboard focus, a race name in the answer; not the tour), fading in over 180ms, until
  the lens is let go, unless that's the question the open answer answers (a phone's tap holds its track, and a
  laptop's mouse may rest on the track it clicked): then it's still "Ask a follow-up". A click on a track puts that question in the field as text, typing in line by line (a cover in
  the field's colour over each line, drawn off it in steps: 200ms, then 160ms for the second), and a 2px red line
  sweeps under the field (300ms, then fades) as the box's edge flashes red with the lens's ring (none of it under
  reduced motion). While an answer comes, Ask stays red and carries the engineer's equalizer over its word
  (round 3, L5: dark on the box, it read as gone). After a failed answer the question comes back in the field and
  Ask reads Retry. The top bar's ASK on `/` puts the cursor in the field. The chat is called only when someone asks.
- **The answer opens on the ask box's dark material** (the craft pass, Dec 14; round 3, S2: one answer surface at
  every size, attached to the box). On a laptop it takes the headline's place: the headline keeps its room unseen, so
  the map never moves, and a `map-ink` surface covers the band from its left edge (40px in) to the box, butting
  it, so the box reads as widening left to answer where you asked. Its header is the question, in a 36px row in line
  with the box's, in Barlow Condensed 800 (`clamp(22px, 1.65vw, 26px)`, line height 1.05, white, one line where it
  fits and two at most), over the answer at speech size, Barlow `clamp(18px, 1.39vw, 22px)` (18px up to 1295px wide,
  20 at 1440, 22 from 1583) at line height 1.5, in one column at most 60ch wide in its own size (about 70 characters a
  line), with Hide (x) at the surface's top right; no chip of its own (the box's names the speaker). Its alert stays
  16px. It covers no track. While the answer fits, the surface is as tall as the box (waiting, a failure, "No answer
  came back", a short answer). An answer longer than that takes the band's foot too (round 5, his pick (b2)): the
  surface reaches down to the band's bottom edge, the page's foot on a laptop (6.2 lines at 1440 in race week, 6.7
  under a one-line question), and the box's dark is painted down with it (painted only: the box keeps its height), so
  the bottom reads as one slab with no strip of paper under the box. Its top, the box, the map and the lens don't
  move; it stays down till the next question. The answer scrolls under its pinned question from its first line (it
  never follows the stream down); only while there's more below, a 40px fade at the foot and a chevron at its right
  say so; a waveform and "Transmitting…" while it starts; Hide (x) or Escape brings the headline back. Under 1100px the answer opens inside the ask box (at most 300px on a tablet,
  shorter on a short phone).

## Checks
- `verify.json` (repo root) runs the UI check on every change under `frontend/`: the production build against the
  local fixture API (`pnpm build:e2e`, `e2e/serve.mjs`), the e2e suite with its screenshot baselines at 1440, 768
  and 390, then overflow, contrast, fonts, console errors and reduced motion on each route in `routes`.
- The e2e suite and the check never reach the production API, the chat or OpenF1: the e2e build points both at
  `e2e/fixture-api.mjs`, which serves saved JSON from `e2e/fixtures/` and answers 404 to anything else.
- The homepage build updates the check with this file: the font check expects Barlow and Barlow Condensed, the
  smallest-text check moves to 13px and 12px, and new baselines need Joythish's OK (CLAUDE.md, Gates). It also
  updates `.claude/rules/design.md`, which auto-loads for every frontend file and restates the old rules (11px,
  `text-f1-red-text`), and the comments and e2e notes that cite the old file (the 11px floor, #DC0000, the
  sidebar and tab bar, the heading spacing, the two motion exceptions).

## Known departures (once this file is live)
Every page but the homepage, until it's rebuilt: Standings, Races, a race, Drivers, a driver, Chat, Predictions,
Live, Academy, Dashboard (`/dashboard`), and the error, loading and 404 pages. They keep the old fonts (Inter,
IBM Plex Sans, JetBrains Mono), the old greys and 11px text inside the new shell. Each page gets a board for
Joythish's look before its rebuild, and leaves this list when it's rebuilt to this file. A route added to
`verify.json` before the homepage build (brief 003's race page) stays on this list until then. Still true from
the old list, on those pages:
- small `red` text, faded `muted/NN` text, `rounded-sm` on some panels, fade-ins longer than 300ms and
  `box-shadow` glows;
- a LIVE label with a pinging dot on Live while no session is running, and pulsing live dots in Chat;
- the shared chart: a changed value counts for 0.8 to 1.05s, not 150ms, and on Standings its legend toggles are
  about 17px tall and their swatches glow;
- page titles at 24px (20px on the error page, 14px in Chat).

The homepage build fixes what it reuses: the chart (the title fight shares it) and the notice shown when the
briefing can't be reached (`components/data-link-down.tsx`: a `rounded-sm` panel, a retry button under 44px, a
150ms hover).

## Notes (how this file was made; not rules)
- **Merged with the homepage build** (feature/homepage-new-look, Dec 2): the new shell, the homepage and the
  check's updates went in together, so no live page was judged against this file before it was built to it.
- **Sources:** option A's homepage board and six more (news day, after a race and race week, each on desktop and
  phone), private design canvases whose links are in the project's own notes, not in this public repo; Joythish's
  Nov 30 decisions; and the DESIGN.md this replaces (main at ba8c481). Sizes and colours were read from the
  boards' own styles; contrast was computed with the WCAG formula.
- **Kept from the old file:** the formats (deltas now with `red-text`; points behind with U+2212 and the bare
  numeral in position columns are new), team colours and their text limits, the LIVE rule, the 300ms and
  400ms motion rules, GSAP, empty states, the engineer's honesty rule, accessibility, the Academy name, no light
  mode, the checks.
- **Retired:** Inter, IBM Plex Sans and JetBrains Mono; the grey ramp (#0F0F0F to #2B2B2B); red #DC0000 and red
  text #FF5C5C; cyan as the engineer's colour and the focus ring; gold, silver and bronze; the 224px sidebar, the
  breadcrumb bar and the phone tab bar; 11px text; "no hero sections". The old fonts and greys stay in
  `globals.css` until the last known departure is rebuilt.
- **The six design calls** (Joythish kept every default, Dec 2; the open question numbers above point here):
  1. *The other pages:* the boards draw only the homepage. Default: the same shell, colours, type and shapes,
     with a page head (a slanted tag, a 48px title, a muted line) in place of a hero, and tables at today's
     density. Each page gets a board before its rebuild.
  2. *The championship colour* is #27F4D2, Mercedes' own teal, so in 2026 it reads as Mercedes. Default: keep it
     fixed as the title colour (like `news`), whoever leads.
  3. *The phone's nav:* the boards drop the bottom tab bar for a Menu button and an ASK button at the top.
     Default: as drawn.
  4. *The outlined numeral* reverses the old "no big faded watermark" rule. Default: allowed once, on the
     homepage hero, as a shape.
  5. *Focus ring:* the boards show none. Default: 2px white, chosen by Claude (cyan retires with the old look).
  6. *The off-season:* no board draws the weeks after the last race, when no race is on file ahead and the news
     is quiet. Default: the hero holds the champion (a CHAMPION tag, the title's final points and margin, only
     once the stored standings reach the season's last raced round), and the next-race panel says when the next
     calendar is due instead of a countdown. Each number is said once (Dec 10): the standfirst gives his final
     points and margin, and the three stats what it doesn't, his Grand Prix wins, podiums and starts from pole.
