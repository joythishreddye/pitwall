# Where the copied skills come from

`issue` is PitWall's own. The others are copied byte for byte from upstream but for the edits the table lists, under
their own licenses; don't edit them here for anything else. How PitWall uses them: `.claude/rules/design-skills.md`.

| Folder | Upstream | Commit | License | Left out |
|---|---|---|---|---|
| `react-best-practices/` | github.com/vercel-labs/agent-skills, `skills/react-best-practices` | `5a37a6329fbad3666c3207392a6a7c0110e92efb` (2026-11-20) | MIT, per the repo's README | nothing |
| `web-design-guidelines/` | same repo, `skills/web-design-guidelines` | same | MIT, per the repo's README | nothing (its rules are pinned by SHA-256 in its SKILL.md) |
| `impeccable/` | github.com/pbakaus/impeccable, `plugin/skills/impeccable` (SKILL.md, `reference/`) plus the root `LICENSE` and `NOTICE.md` | `6b31da1dc1b88259f599e00dd33099cf17b0dda2` (v4.13.1, 2026-12-09) | Apache-2.0 | `scripts/` (the launcher, which downloads the engine program and sends usage data unless turned off), the plugin's agents and hooks |
| `charles-unreasonable-craft/`, `charles-polish/`, `charles-unslop/`, `charles-design-principles/`, `charles-ux-animation/` | github.com/LemonFace0309/charles-skills, `skills/design/<name>`, plus the root `LICENSE` in each folder | `f9d598c88659dda9324f6da873884f1d7d797dfa` (2026-12-14) | MIT (Charles Liu); `charles-unslop/` is CC BY 4.0, adapted from github.com/heydamir/unslop by Damir Sokolovsky: keep its credit line in SKILL.md and README.md, and the note at the top of its LICENSE (added here) | left out (his Dec 18 pick): unreasonable-craft's step 2 and its `references/assets.md` (they searched the project's `.env` files for API key names and made assets with paid models), with the lines that pointed at them: SKILL.md's Assets checklist line, steps 3 to 6 renumbered 2 to 5 (and `references/critique.md`'s "step 5" with them), and README.md's asset and API key words; changed (Dec 24, the pre-push review), in both `scripts/` folders: `web-frames.mjs` takes only a plain `--name` (it empties that folder) and stops waiting for images after 5s, and `sheet.mjs` refuses a zero `--fps` or `--step`; not used: `scripts/sheet.mjs` (needs ffmpeg). `scripts/node_modules/` comes from `npm install --prefix <skill>/scripts` (playwright-core 1.63.0, sharp 0.35.5, pinned by its package-lock.json) and is gitignored |

Charles Liu's other skills (charles-hero-effects, charles-create-graphics and the rest) were not copied.
Vercel's other skills (deploy-to-vercel, vercel-cli-with-tokens, vercel-optimize and the rest) were not copied.

Playground isn't copied: it's Anthropic's plugin, enabled in `.claude/settings.json`
(`playground@claude-plugins-official`). It follows the marketplace's updates rather than a pinned commit: after one,
recheck `claude plugin details playground@claude-plugins-official` (one skill, no hooks, no MCP servers).

## Updating one
1. Clone the upstream repo at its newest commit into a scratch folder.
2. Replace the folder here with the same files (same list, same files left out), make the edits the table lists
   again, then `diff -r` against upstream: no differences but those edits.
3. Read what changed upstream (`git diff <old commit> <new commit> -- <path>`) for new commands, downloads or
   network calls before committing, and update the commit column above.
