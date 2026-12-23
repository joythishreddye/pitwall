# Design skills (added 2026-12-09; where each came from: `.claude/skills/SOURCES.md`)

No `paths` on purpose: these load in every session, since Impeccable's `init` and `document` write files at the
repo root before any frontend file is read.

- **DESIGN.md wins over every design skill,** including the lines Impeccable's `craft-floor.md` marks as bans: the
  hero's slanted tag and meta line above the name, and ROUND n OF n above the next race, come from DESIGN.md and
  stay. Impeccable's `document`, `init` and `extract`, and any redesign, write DESIGN.md, PRODUCT.md or
  `.impeccable/`: never write or change DESIGN.md or PRODUCT.md, or add or change `.impeccable/` files, without his OK,
  even when a question goes unanswered (an away run parks it instead).
- **Impeccable runs without its engine here.** Skip every `scripts/impeccable` step (context, detect, shot, live,
  live-server, critique-storage) and take its "launcher unavailable" path: read DESIGN.md directly. Never run
  `npx impeccable` (install, login, update), and don't offer an Impeccable account.
- **Rendered evidence comes from captures:** the e2e baselines in `frontend/e2e/*-snapshots/`, a verify-outcome run's
  screenshots, or Claude's own look, `npm run look` in `frontend/` (CLAUDE.md, Gates), which runs without asking. Never
  start a dev server or any other browser for a design skill without his OK.
- **Vercel's react-best-practices gives way to `frontend.md`** and the React Compiler lint rules ESLint enforces (no
  refs read during render, no synchronous setState in effects).
- **web-design-guidelines reads code;** it doesn't replace verify-outcome.
- **Playground pages go in the session's scratchpad,** never in the repo.
- Never add Vercel's deploy-to-vercel, vercel-cli-with-tokens or vercel-optimize.
- **Charles Liu's skills (added 2026-12-14)** follow the same rules: DESIGN.md wins, and their captures (web-frames.mjs)
  run only against the fixture build with his OK. PitWall's copy of charles-unreasonable-craft has no asset step: its
  step 2 and `references/assets.md`, which searched `.env` files for API key names and made assets with paid models,
  were taken out on his Dec 18 pick (`.claude/skills/SOURCES.md`); an update never brings them back. Its scripts need
  `npm install --prefix <skill>/scripts` once per checkout.

## The routine for UI work (his ask, 2026-12-09)
These run without being asked. Name each one, with what it found, in the change's report.
- **React or Next.js code** (any `frontend/**/*.{ts,tsx}` change): read react-best-practices' SKILL.md first and
  follow the rules that apply. Where it disagrees with `frontend.md` or the lint rules, those win.
- **Before a UI change counts as done:** run web-design-guidelines on the changed files under `frontend/`, then fix
  or list what it finds, before verify-outcome. It reads code; verify-outcome still judges the rendered page.
- **A choice between looks** (layouts, screens, colours, spacing, motion) goes to Joythish only before he has picked
  the page's look, or when it would change that look, undo one of his picks or break one of his rules. For those,
  build a Playground page in the session's scratchpad so he can compare them, instead of describing them. `open` it
  for him: viewing a file in his own browser is fine, since the rule above is about the servers and browsers Claude
  runs (only the look's runs without asking), not his own browser. While he's away, put its full path in the report
  instead. When Playground doesn't fit the choice, use an artifact page or images.
- **Every other choice inside a look he picked is Claude's** (his Dec 14 "I want you to figure that out"): a size, a
  zoom, a gap, a timing, where an answer opens. Decide from shots taken only as the "Rendered evidence" bullet allows:
  at his window (about 1910x950) when such a shot exists, else at 1440x900 and 390, and a size nobody could shoot goes
  on the list for his one look at the end. Make the change, and name it in the change's report in one line, with how
  to undo it. These choices stay inside DESIGN.md: a DESIGN.md change waits for his OK (first bullet), and so does
  regenerating the baselines (CLAUDE.md, Baselines), so gather what needs his OK for that one look. His rules are his
  own words, with their date; his picks are the choices he made himself. A choice he handed back ("go with your pick")
  stays Claude's, and so does any other limit Claude set for itself: both can change. Why: after those words, six look
  choices still went back to him during the homepage polish (the lens, the nav gaps, the round 5 layout, the answer's
  room twice, the zoom). Three got "go with your pick", and two more matched Claude's own pick; the sixth came from a
  blank left side he spotted himself.
- **A design change passes only if it beats the best version so far side by side** (his rule, Dec 22, 2026: "a design
  change passes only if it beats the best version so far side by side, never by an AI critic's score"; memory note
  feedback_critic_does_rounds). No score decides whether a change stays: no critic's score, bar or weighted average, and
  no skill's own scored loop (charles-unreasonable-craft's 9-or-more bar, Impeccable's critique scores) overrides this
  rule. Put the best version so far and the changed one next to each other at the same window size, state and moment,
  live wherever motion matters (the same scripted pointer path on both, filmstrips at the same milliseconds); the change
  stays only if it clearly wins, and a tie keeps the best so far. Claude may make that call inside a look he picked; what
  he judges, he sees as both versions live, unlabelled, with no recommendation shown before his pick. A critic may still
  list problems, as input, never as a verdict. Stop after two rounds in a row with no new best and show him the best.
  When a picked design is the reference (his Dec 13 mockup for the homepage), "best so far" starts as that design, and
  a departure from it needs a stated reason (a phone, the keyboard, reduced motion, an accessibility check, data the
  site doesn't have), never "it seemed better". Why: in the Dec 14 to 17 craft pass five critics moved the homepage's
  score from 5.85 to 6.75, and each of his six Dec 22 complaints traced to a change a critic had asked for; side by side
  on Dec 22 he picked the Dec 13 mockup over the build.
