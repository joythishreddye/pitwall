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
- **Accessibility:** text at least 4.5:1 (3:1 for large text); a visible focus ring, 2px solid white with a 2px offset
  (the boards turn off the browser's outline, so the build must add it); touch targets at least 44px on every pointer
  (the boards size every control to 44px or more; a link inside a sentence, like the homepage's credit, is the
  exception); `cursor-pointer` on everything clickable; `prefers-reduced-motion` respected (`respectsReducedMotion()`
  in `lib/gsap.ts`).

## Don't
- **No text under 13px on desktop and tablet, or under 12px on a phone.** (Three 11px countdown labels on the
  after-race phone board go up to 12px in the build.)
- **No LIVE label or pulsing live dot outside a session.** "LIVE" means an F1 session is running now, from the session
  times (the LIVE nav item is a link to the Live page, not a status label). Outside one, show the next session or
  nothing. The homepage's race week goes by its briefing, which holds until its `validUntil`: past it with no newer
  one, a race under way or a result coming in reads "Abu Dhabi: checking for the latest." (in the lens "Checking for
  the latest…"), from the first paint too. Before the race its day and the countdown stay.
- **No text still fading in or counting up 400ms after it appears.** Entrances (stagger included) finish within
  300ms; counters show the value on load and animate only when the value changes (150ms). The UI check reads
  contrast 400ms after load, and half-faded text fails it. (Lines may take longer to draw: a chart's, and the
  homepage's tracks.)
- No corner radius on panels, rows or tiles; controls get slanted ends, not rounded ones (the question box's send
  button slants its left end only, flush with the panel's edge, as option A's board draws it); `50%` only for dots,
  avatars and markers.
- No shadows for elevation, no glassmorphism or `backdrop-blur`. Gradients only in three places: the hero's team
  slab (with its thin diagonal stripes), the face tiles, and the photo's fade into the ground.
- **One outlined numeral at most per page, on a hero only (the map homepage has none)** (the winner's 1, or a quote mark on a news
  day): 2px white stroke at 20 to 30% opacity, no fill, `aria-hidden`. It's a shape, not text, like a team slab.
  No other faded or watermark text (open question 4).
- No spring, bounce or overshoot; no hover scale on cards; never animate `width`, `height`, `top` or `left` (one
  exception: the homepage's ask box eases taller as an answer opens).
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
- The boards are still pictures. The homepage map moves: its tracks draw in once, then the lens opens and follows the
  mouse or the scroll (The homepage: the season, mapped has every timing). The draw is CSS and the lens its own frame
  loop, not GSAP. Under reduced motion the tracks are there from the first frame and the lens goes straight where it's
  sent.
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
    and replaces the old Chat nav item.
- **Phone, and any width where the full bar doesn't fit:** a top bar with the wordmark (24px), a 44px Menu button
  (1px `control-rule` border) and a 44px red ASK button. The full bar needs 1080px with its gutters (measured at
  the build), so it shows from 1100px and tablets take this bar. The Menu opens a panel under the bar with the 7
  items (48px rows, the active one with a 3px `red` bar on its left); Escape or a link closes it. ASK opens Chat.
  There's no bottom tab bar (open question 3).
- **The homepage has its own top bar and credit line** (The homepage: the season, mapped). Every other page keeps this
  shell.
- **A page that fills the window under the bar** (Chat) sizes itself by `--pw-header-h` (globals.css: 61px, 65px
  from 1100px, each bar with its rule), never a number of its own.
- **Footer:** one line in Barlow 13px `muted`: "Unofficial fan project. Not affiliated with Formula 1, the FIA or
  Formula One Management", then the data credits, whose links meet the 44px target (padding, not bigger text).
- The sidebar, the breadcrumb bar and the phone tab bar retire with the old shell, on every page at once (the
  shell is shared), so the shell moves in the homepage build.

## The homepage: the season, mapped (Dec 13, his pick of the three directions; built to its mockup and locked Dec 24)
The homepage is one picture: the season's tracks on a light page, a round night lens that shows each race underneath,
one headline, one line and the engineer's ask box (his lean-text rule: no briefing lines, tables or next-race panel
here; they live on their own pages). It's the Dec 13 mockup Joythish picked, and picked again on Dec 22 over a build
that had grown away from it one small improvement at a time. So every size, colour and timing here is the mockup's own
or one he picked after it, and he locked the page on Dec 24 ("this homepage looks good", "lets lock this"): a change
stays only if it beats this page side by side (`.claude/rules/design-skills.md`), never because it seemed better.
Where the build leaves the mockup, the reason is in the last bullet. Source: `components/home-map/`, the plain parts
in `lib/season-map.ts`; `npm run look -- home-vs-mockup` sets the two beside each other, with their numbers.
- **What leads:** the tracks and the lens, then the headline. The ask box is small, dark and quiet in the corner. On
  the resting map every track is ink with grey contour lines round it; team colours live inside the lens. The one
  exception is the race the lens parks on: red in race week, its winner's team colour after.
- **Light page, dark site.** The homepage is light top to bottom, on `/` only (`data-home-map` marks it); every other
  page stays dark until its own redesign. Its colours are the `map-*` tokens: `map-chalk` #E6E8E8 (the page),
  `map-ink` #15171B (the tracks, the headline, the ask box), `map-soft` #4A5058 (the line under the headline, the
  links, the credit), `map-line` #A3A9B0 (the contour lines), `map-night` #0D0F13 (the lens) and `map-night-text`
  #AEB4BB (small text in it); in the ask box `map-who` #B8BDC4 (its name), `map-paper` #F2F3F4 (the answer),
  `map-field` #22252B and `map-field-hint` #9AA0A8 (the field and what it offers). Letters are drawn at the system's
  own weight here (no `antialiased`, which thins them on a Mac). The ask box keeps the shell's dark values inside it
  (`data-dark`), so its focus ring is white; elsewhere on `/` it's ink.
- **The top bar and the credit** lie straight on the map, with no bar or rule of their own: the red radio tile (34 by
  26px) and PitWall in Barlow Condensed 800, 26px, `map-ink`; Standings, Races, Drivers and Academy in Barlow 500,
  16px, `map-soft` at the right; one credit line at the page's foot, 13px `map-soft`, ending at "Jolpica F1", its link
  DATA_LICENSE.md. No ASK button: the ask box is on the page. Every other page keeps The shell's.
- **The tracks.** Every race of the season in round order, outlines from `lib/constants/circuits.ts` (licences in
  DATA_LICENSE.md), across the whole page from under the top bar down to the headline: of 6 to 10 columns, the count
  whose cells have the biggest side (8, 8 and 7 on a laptop), the short last row centred. A one-line headline keeps
  one line's room and the tracks take the rest. Each is centred by its own outline, fitted to 74% of its cell, turned
  up to 8 degrees and set up to 4% off its cell's middle, so the grid reads as a map (Madring is stood upright; it and
  Sepang are drawn with rounded corners). The line is `map-ink`, about 2px. Round it run five contour lines in
  `map-line`, all the same strength, drawn for every track at once so neighbours' lines run into each other (44, 35,
  26, 18 and 10px wide and the line 2.2px, at the median scale 0.3).
- **The draw.** Each outline draws itself in once over 1.3s, each round 45ms after the one before, so a 23-race season
  is drawn in 2.3s. The contours are there from the start. At 1.5s the lens opens, growing 8% of the way to its size a
  frame. Nothing else on the page comes in.
- **The lens** is a hole in the page onto the same map at night: `map-night`, every track lit in its winner's team
  colour (a wide glow at 35%, the line at 1.7 times its width, a white core) with its five contours at 22%, grey for a
  race not yet run. It's one size on every race: its radius is 74% of a cell's smaller side, 84 to 170px (a phone's,
  34% of the screen's width, at most 150px). Round it a 5px band of the page and a 1.5px `map-ink` ring, 3px while it
  stays on a clicked track.
- **Its label is there whenever the lens is on a track,** and changes the moment another is nearest, at any speed;
  past the tracks the lens is empty. It says Round n (13px 500, `map-night-text`), the race shortened to "GP" (24px
  800 Barlow Condensed, white), then who won and from where in the team's colour ("Antonelli, from 2nd", 15px 600),
  with a soft night shadow behind the words. Every line stays inside the night: the label moves up, or a long race
  name takes two lines.
- **Moving.** The lens follows the mouse over the whole page but the ask box and the top bar's words, tracks and gaps
  alike: each frame it covers 14% of the way left (30% on a phone, where it follows the scroll), so it glides, lands
  without overshoot and never sticks between tracks. With the mouse in the ask box, on the wordmark or on a link in
  the top bar it stays where it was. It never covers those words (his catch, Dec 24): it goes no higher than the top
  row of tracks, and by the wordmark and the links it stops lower, its ring just under them, while its label stays
  with the track. With the mouse still for 3.5s (9.5s after it last moved in the off-season) it moves on: to the next
  track, one every 3.5s, or home to the race it parks on (1s after the mouse goes into the ask box, onto the top bar's
  words or off the page).
- **Asking.** A click (a tap) on a track asks its question, "How did Antonelli win the Miami Grand Prix from pole?",
  and opens the engineer's saved answer at once (one a race, `lib/constants/race-answers.json`): "Transmitting…" for
  half a second, then a word at a time. A race with none puts its question in the ask box, not sent ("What happened in
  Abu Dhabi last year?" for the race coming up). The lens stays on the track until the answer is put away, another
  track is clicked or something is asked. A click past the tracks lets it go.
- **The year's three states** (the briefing's `picture.kind`). Off-season: the lens tours the map from the season's
  middle race. Race week: it parks on the next race, red on the page and in the lens, the label counting down ("Lights
  out in 3d 01:00:00"). After a race: it parks on that race, in its winner's team colour, with the podium in the
  label. On a phone the parked race is first in the column.
- **Words.** The headline in Barlow Condensed 800, `clamp(52px, 7vw, 108px)` (50px on a phone), line height 0.84,
  `map-ink`, with one line under it (Barlow 500, 17px, 15px on a phone, `map-soft`), both edged in the page's colour
  so no track line runs through them; the headline's edge is drawn behind all of it, so it cuts no letter. In race
  week and after a race, a headline with a hanging letter before its last word has a line height of 0.95. Off-season
  "The 2026 season, track by track." over "Move over a track to see who won there. Tap one to ask about it."; race
  week "Abu Dhabi, this Sunday." over "The last race of 2026. Move over the other tracks to see who won there."; after
  a race the briefing's title over "From fourth on the grid, in the last race of 2026. Tap any track to ask about it."
  On a phone the line says to scroll. Past the briefing's `validUntil` with no fresh one, race week stops saying the
  race is on.
- **The ask box:** `map-ink`, 440px wide in the bottom right corner, level with the words (on a phone the full width,
  stuck to the screen's foot): the red radio chip and "Your AI race engineer" (15px, `map-who`), then a one-line field
  (52px tall, 16px) with a red slanted Ask (19px 800). The focus ring goes round the field and Ask together while
  either has the focus; by keyboard Ask adds a line down its left side. The field offers a question an empty Ask
  sends: the briefing's first in the off-season, else the parked race's own.
- **The answer** opens in the box over its field, which keeps the question: 16px, line height 1.5, the box easing
  taller (350ms) to at most 340px of answer. The map and the lens don't move, and it may cover the tracks and the lens
  under it, as a chat box does (his words, Dec 24: "its fine even if my AI box covers up the content"). At rest the
  box may cover the foot of a lens on the last row, never its label. "Transmitting…" with the waveform until it
  starts; it scrolls from its first line, and fades at the foot while there's more.
- **A phone** (under 760px) has one zigzag column of tracks, rows 60% of the screen's width tall; the lens stays near
  42% of the screen while the page's scroll moves the tracks under it, and settles on the nearest once the scroll
  rests (300ms).
- **While the season loads** the ask box is there from the first paint and the headline keeps its room, so nothing
  moves when they come. LOADING THE SEASON and its red scan line come up only after 0.6s. A load that fails says so in
  the map's place, with a retry.
- **Where it leaves the mockup, and why.**
  - *The keyboard:* every track is a button in an unseen list ("Round 5, Canadian Grand Prix: won by Antonelli from
    pole"). Focus moves the lens to it with a 3px ring, Enter asks its question and goes to the ask box. Escape or an
    X puts an answer away; the first click on a question the page put in the field picks all of it.
  - *His notes, Dec 24:* the lens's one size and its empty night past the tracks; a click opens the saved answer; the
    tracks take the room over a one-line headline.
  - *Phones:* a menu button (the mockup's phone had no way to the other pages); pinch zoom works over the map; a tap
    scrolls its track under the lens; an answer at most `58svh - 268px` tall,
    so the lens's label stays in view over it; the page never under 640px tall, for a phone held sideways.
  - *Reduced motion:* the tracks are drawn from the first frame and the lens goes straight where it's sent; no tour.
  - *Contrast:* in the lens a team's colour is lifted just enough to read, 4.5:1 (Red Bull and Ferrari); on the page
    the parked race takes the team's darker shade where its colour is under 3:1.
  - *Licences:* the credit's link is DATA_LICENSE.md, which has every data and map credit with its licence. Every other
    page's footer spells them all out.
  - *Data:* in race week the parked race's contours are red in the lens (the mockup knew who would win); a race with no
    result shows its day.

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
