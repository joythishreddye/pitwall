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
- **Rendered evidence comes from captures that already exist:** the e2e baselines in `frontend/e2e/*-snapshots/` or
  a verify-outcome run's screenshots. Never start a dev server or a browser for a design skill without his OK.
- **Vercel's react-best-practices gives way to `frontend.md`** and the React Compiler lint rules ESLint enforces (no
  refs read during render, no synchronous setState in effects).
- **web-design-guidelines reads code;** it doesn't replace verify-outcome.
- **Playground pages go in the session's scratchpad,** never in the repo.
- Never add Vercel's deploy-to-vercel, vercel-cli-with-tokens or vercel-optimize.
- **Charles Liu's skills (added 2026-12-14)** follow the same rules: DESIGN.md wins, and their captures (web-frames.mjs)
  run only against the fixture build with his OK. charles-unreasonable-craft's step 2 never runs here (it looks for API
  keys and makes assets with paid models). Its scripts need `npm install --prefix <skill>/scripts` once per checkout.

## The routine for UI work (his ask, 2026-12-09)
These run without being asked. Name each one, with what it found, in the change's report.
- **React or Next.js code** (any `frontend/**/*.{ts,tsx}` change): read react-best-practices' SKILL.md first and
  follow the rules that apply. Where it disagrees with `frontend.md` or the lint rules, those win.
- **Before a UI change counts as done:** run web-design-guidelines on the changed files under `frontend/`, then fix
  or list what it finds, before verify-outcome. It reads code; verify-outcome still judges the rendered page.
- **A choice between looks** (layouts, screens, colours, spacing, motion): build a Playground page in the
  session's scratchpad so Joythish can compare them, instead of describing them. `open` it for him: viewing a file
  in his own browser is fine, since the rule above bans dev servers and browser automation. While he's away, put
  its full path in the report instead. When Playground doesn't fit the choice, use an artifact page or images.
