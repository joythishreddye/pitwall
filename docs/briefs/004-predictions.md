# 004 · Predictions tested on past seasons

- **Status:** proposed 2026-11-29 by Claude; he said yes to it the same day. Nothing is built yet. Every open call
  below has a recommended option, and the build starts on those unless he changes one (a change gets a follow-up PR).
  Open call 1's milestone moves happen on GitHub only with his OK. Round 2's review notes were folded in on
  2026-11-29 with his OK: the blend's rules, the CI split for lightgbm, the passing feature and the `.txt` model file.
  The build notes' second review was folded in with his Q14 OK (written 2026-11-29, merged 2026-11-30): points before
  the race for drivers with no qualifying row, the fresh-process lightgbm test and the non-finish rule's scope. The
  passing feature counts finishers only, with their places renumbered among them, which goes past that review's fix:
  his pick, Nov 30. That PR's own reviews added the ML tests' folder, their ruff codes and how they block a merge
  (Claude's call, so the build's CI holds).
- **Dates (D16 step 5):** Dec 21 to Jan 3.
- **Sources:** decisions D4, D9 and D16 live in the local project notes, which a cloud session can't read; what this
  brief needs from them is written out below. So are the one-off research scripts behind its numbers, which is why
  the build's own scorer has to reproduce them (acceptance criterion 1).
- **Issues:** #7 (features, P2a), #8 (the models, P2b+P4), #9 (Monte Carlo and the strategy engine, P2a), #10 (the
  predictions UI, P2a). Open call 1 re-scopes them.
- **Rules (D9, Nov 20):** temporal train/test splits; models that fit Render's 512 MB; versioned model files in
  `backend/app/ml/models/`; compared with the qualifying-order baseline; reported as NDCG@3, Top-1 and Spearman.
- **Later use (D4):** in March the public prediction log starts, so a stored prediction must say when it was made.

## The catch first: doing nothing already meets issue #8's targets
Issue #8 asks for NDCG@3 above 0.7, Top-1 above 30% and Spearman above 0.6. Predicting that the race finishes in
qualifying order meets all three over the 2022 to 2025 test seasons pooled; season by season, NDCG@3 dips below 0.7
in 2022 and 2024 and Spearman below 0.6 in 2022 and 2023 (Jolpica's full results and qualifying, fetched 2026-11-29
02:50, scored as defined below; the starting grid for comparison):

| Season | Races | Qualifying order: NDCG@3 | Top-1 | Spearman | Starting grid: NDCG@3 | Top-1 | Spearman |
|---|---|---|---|---|---|---|---|
| 2018 | 21 | 0.713 | 48% | 0.597 | 0.722 | 48% | 0.578 |
| 2019 | 21 | 0.755 | 38% | 0.627 | 0.790 | 38% | 0.626 |
| 2020 | 17 | 0.695 | 59% | 0.608 | 0.701 | 59% | 0.600 |
| 2021 | 22 | 0.725 | 55% | 0.651 | 0.711 | 50% | 0.649 |
| 2022 | 22 | 0.673 | 45% | 0.587 | 0.677 | 45% | 0.527 |
| 2023 | 22 | 0.730 | 68% | 0.596 | 0.725 | 64% | 0.586 |
| 2024 | 24 | 0.669 | 50% | 0.746 | 0.687 | 46% | 0.730 |
| 2025 | 24 | 0.818 | 67% | 0.655 | 0.816 | 67% | 0.651 |
| **2022 to 2025** | 92 | **0.724** | **58%** | **0.648** | | | |
| 2026 so far | 21 | 0.690 | 67% | 0.686 | 0.721 | 71% | 0.635 |

- So the bar is **beating the qualifying order on the same races**, not #8's fixed targets: a higher NDCG@3 and
  Spearman, and a Top-1 at least as high (one race moves Top-1 by about a point, so a tie there counts). Acceptance
  criterion 3 holds the rule.
- The margin is narrow: over 92 races the qualifying order's own 90% interval is 0.686 to 0.761 for NDCG@3 and
  0.617 to 0.681 for Spearman (bootstrap over races). Compared season against season, a gain of a few hundredths
  would be lost in that spread; paired on the same races it isn't (the two-number check below gains 0.03 with its
  interval above zero). So the comparison is paired and its interval is reported.
- These numbers use Jolpica's classified order, which the database stores as every car's `position`, retirements
  included (see Landmines). So the build's own scorer, reading the database, should reproduce this table within 0.01
  before any model is trained. That's the scorer's test.
- The fetch took 88 Jolpica calls, and its data isn't in the repo: criterion 1's scorer rebuilds these numbers from
  the database.

## Is there room? A two-number check says yes, except across a rule change
A blend of two numbers, 70% qualifying place and 30% average finish over the driver's previous 5 races (the weight
picked on 2019 to 2021 only; prior races only), scored on the same races (a one-off research
script, run 2026-11-29 02:56):

| Races | Qualifying order: NDCG@3 · Top-1 · Spearman | The blend | Paired gain, 90% interval |
|---|---|---|---|
| 2022 to 2025 (92) | 0.724 · 58% · 0.648 | 0.755 · 61% · 0.663 | NDCG@3 +0.032 (+0.008 to +0.054); Spearman +0.014 (+0.008 to +0.021) |
| 2026 (21) | 0.690 · 67% · 0.686 | 0.672 · 52% · 0.696 | NDCG@3 −0.018 (−0.065 to +0.028); Spearman +0.010 (−0.002 to +0.023) |

- **There's room:** even two numbers beat the qualifying order on 2022 to 2025, with both intervals above zero.
- **Old form misleads after a reset:** in 2026 the blend's winner pick fell from 67% to 52%. Early-season form came
  from 2025's cars. The model needs form that restarts or fades at a regulation change (see Landmines).
- **So the model has two bars:** the qualifying order (gated) and this blend (reported next to it), judged by the same
  rule (criterion 3). A LightGBM model that can't beat a two-number blend isn't earning its place: open call 3 then
  ships the blend.
- **The blend's rules, as the table's numbers were made (except as below):** score = 0.7 × qualifying place + 0.3 ×
  form, lowest first, ties kept in qualifying order. Form is the mean of the driver's stored `position` (so a
  non-finish counts at its classified place) over his last 5 races before this one, in date order and across seasons
  (2018 warms it up). A driver with no earlier race uses his qualifying place for form. The weight was picked on
  NDCG@3 plus Spearman.
- **Drivers with no qualifying row** go to the back of the qualifying order, for the baseline and the blend alike.
  Both research scripts ordered those few by their finish, a small leak: the scorer orders them by points before the
  race instead, most first, then by driver id, so every run gives the same order. Points before the race are as the
  Landmines define them: his points from the season's earlier races in `race_results`, 0 if he has none (so round 1
  goes by driver id). Never the stored standings: they hold every round only for 2026, and an earlier season has only
  its final round, which already includes this race. Earlier races' results are stored before lights out, so a live
  prediction can use the same rule. These drivers sit at the back, so NDCG@3 and Top-1 don't move.

## Goal
1. A model that ranks a race's drivers after qualifying, trained only on races before the one it predicts.
2. A backtest report: each season from 2022 to 2025 predicted walk-forward, and 2026 as its own holdout, with the
   model's numbers next to the qualifying order's.
3. Stored predictions the API reads: `GET /api/v1/predictions/next-race` and `GET /api/v1/predictions/{race_id}`
   (the prediction, and the result and the race's numbers once it has run).
4. For each driver in a prediction, the top three reasons, in plain words.

## How it works
- **Features come from Jolpica's tables only** (results, qualifying, standings, races, circuits), stored since 2018.
  OpenF1 starts in 2023 and FastF1 runs only on his Mac, so their features would be missing for most training years.
- **The first feature set (about 12, not #7's 35):** qualifying position; gap to pole in qualifying (best of Q1 to Q3);
  gap to the teammate in qualifying; the driver's average finish and retirement rate over the last 5 races; the
  team's points over its last 5 races; championship position and points before the race; the driver's average finish
  at this circuit in earlier seasons; how much the order changes at this circuit in earlier seasons, the mean of
  |grid − finish| per driver (how hard passing is; a signed average sums to zero in every race). It counts only cars
  with a finishing status ("Finished", "Lapped", "+1 Lap", "+2 Laps" and so on) and a stored grid (not NULL), with
  both places renumbered 1, 2, 3 among them: a retirement isn't a pass, and neither is the place a car gains when one
  ahead retires. A grid of 0 is a pit-lane start, ranked behind every grid slot (two or more pit-lane starters share
  the average of their places). Missing values stay missing (LightGBM handles them): rookies, new teams and new
  circuits have no history.
- **The model:** LightGBM's ranker (lambdarank), one group per race, trained on 2018 up to the season before the test
  season. Fixed, modest settings, with early stopping on the last training season. No tuning search in v1 (open
  call 5).
- **Reasons without the shap package:** LightGBM's `predict(..., pred_contrib=True)` gives each feature's share of a
  driver's score (the same tree SHAP values, with no numba). Each prediction keeps the top 3 per driver, worded by
  fixed templates, never by the LLM ("Starts 2nd", "Top 3 in 4 of the last 5 races").
- **Where it runs:** a local script trains, backtests and predicts, and writes rows to `model_predictions` (the table
  exists since migration 002: race, model version, prediction JSON). The API only reads rows. Render installs nothing
  new, so 512 MB isn't touched. LightGBM, pandas and numpy go in a new `backend/requirements-ml.txt` for local runs and
  an ML job in CI, never in `requirements.txt` (which Render installs). The backend CI job keeps installing
  `requirements.txt` alone, as Render does, so an `import lightgbm` the API can reach fails CI instead of crashing
  Render. The ML job installs both files. Tests that need lightgbm, pandas or numpy live in `backend/tests_ml/` (with
  its own `conftest.py` setting the same placeholder env as `tests/conftest.py`), which the ML job runs; the backend
  job's `pytest -q` collects only `tests/` (`testpaths` in `pyproject.toml`), so it never imports them. Ruff's
  `per-file-ignores` gives `tests_ml/**/*.py` the same codes as `tests/**/*.py` (asserts and fake credentials). A
  failing ML test must block a merge: the ML job joins main's required checks (a GitHub ruleset change, his OK at the
  build), and the project gates in CLAUDE.md add its test run.
- **Every prediction says how it was made:** `"made": "backtest"` (after the fact, for the report) or `"made":
  "before the race"` (written before lights out), plus the model version, the training seasons and the time.

## The numbers, defined
- **Per race, then averaged over races** (each race counts once).
- **NDCG@3:** gains 3, 2 and 1 for the drivers who finished 1st, 2nd and 3rd, against the model's top 3.
- **Top-1:** the model's first pick won.
- **Spearman:** the model's order against the finishing order, read from the stored `position` (Jolpica's classified
  order, which already puts every non-finisher behind the finishers).
- **The baseline:** the qualifying order (Jolpica's qualifying P1, P2 and so on), scored the same way on the same races.
- **The interval:** a paired bootstrap over races (1,000 draws) gives each difference a 90% interval. It's reported,
  not gated: with about 90 test races, the interval will be wide, and the report should say so.

## Open calls, with the recommended option
1. **Scope for Dec 21 to Jan 3.** P2a holds #7, #9 and #10, but #9's simulations and #10's pages need #8's model,
   which sits in P2b+P4. **Recommended:** P2a becomes #7 plus #8's race model (this brief); #9, #10 and #8's
   qualifying model move to P2b. Two holiday weeks fit one tested model, not four issues.
2. **When the prediction is made.** **Recommended: after qualifying.** The baseline and the strongest feature exist
   only then. A before-qualifying model (judged against the championship order) can follow.
3. **If the model doesn't beat the qualifying order, or the two-number blend.** **Recommended:** the report says so,
   and the prediction log uses the best simple method that does (the blend, else the qualifying order, named as
   such) until a model beats it; the work turns to features. Never ship a model that loses to a simpler one.
4. **Storing features in `ml_features`.** The table exists, but nothing would read it. **Recommended: no** in v1; the
   script computes features each run (a few thousand rows, seconds).
5. **A tuning search (Optuna).** **Recommended: not in v1.** 81 to 173 training races (2022's split to 2026's)
   overfit a search easily; tune once the walk-forward shows the model is close to the bar.
6. **A page.** **Recommended:** backend and numbers in this window; the page (predicted against actual, the season's
   numbers against pole) in January with #10, on the race page's design.

## Acceptance criteria (each one is a check)
1. `python scripts/backtest_predictions.py` writes `backend/evals/predictions/<UTC time>.json` with each test season's
   NDCG@3, Top-1 and Spearman for the model and the qualifying order (2022 to 2025 walk-forward, 2026 holdout), the
   races counted, and the bootstrap intervals. Its qualifying-order numbers match the table above within 0.01 on the
   same races: the 2022 to 2025 rows, and 2026's rounds 1 to 21 (the full 2026 holdout holds more races by then).
   Its blend numbers match the blend's two rows the same way, with the rules under that table.
2. A leakage test (pytest, database mocked): building race N's features from a fixture where race N's results, the
   standings after race N and every row of later races hold poison values gives the same features as the clean
   fixture, and the clean fixture gives feature values worked out by hand. Race N's qualifying and its race and
   circuit rows stay clean: the after-qualifying model needs them.
3. On the pooled 2022 to 2025 walk-forward, the model beats the qualifying order on NDCG@3 and Spearman, and its Top-1
   is at least the qualifying order's. The same rule applies against the two-number blend, whose numbers sit next to
   it. 2026's numbers are reported, not gated (the regulation reset). If the model fails the rule against either,
   open call 3 applies.
4. The model file is versioned in `backend/app/ml/models/` (LightGBM's text format, saved as `.txt`, since
   `.gitignore` ignores `backend/app/ml/models/*.lgbm`; under 5 MB) with a metadata JSON:
   training seasons, features, git commit, backtest file.
5. The two endpoints read stored rows only (`model_predictions`, plus `races` and `race_results` for the next race and
   the result) and never load a model, with tests (database mocked); `requirements.txt` is unchanged, and a test
   shows that importing `app.main` doesn't load `lightgbm`. That test imports `app.main` in a fresh Python process (a
   subprocess, since pytest may already have loaded lightgbm for another test) and checks that the child exits 0 (so
   `app.main` really imported) and that `lightgbm` isn't in its `sys.modules`. It lives in `backend/tests_ml/` and
   runs in the ML job, where lightgbm is installed, so the check can fail.
6. No migration. Writing stored predictions to production is a data write: his OK until the automatic refresh does it.
7. A model change reruns the backtest and must not drop the pooled NDCG@3 or Spearman of the latest recorded run (a
   CLAUDE.md rule added at merge, like the retrieval eval's).

## Out of scope
- #9's championship simulation and strategy engine; #8's qualifying model; the predictions pages (#10).
- OpenF1, FastF1 and weather features.
- Writing a prediction automatically after each qualifying (it rides on the automatic refresh, which first runs after
  Abu Dhabi).
- Users' own predictions (`user_predictions`).

## Landmines
- **The starting grid arrives with the race result** (`race_results.grid`), so a before-the-race feature must use
  `qualifying_results.position`. Grid penalties then count as the model's error, as they would live.
- **2021 and 2022 sprint weekends** set the Grand Prix grid from the sprint, and sprints aren't stored. The qualifying
  order there is Friday's. Count those races in the report.
- **Points before the race:** standings for every round exist only for 2026 (the seed's `--standings-every-round`).
  So use one definition for every season, in training and prediction alike: the sum of earlier races' points from
  `race_results`, which leaves out sprint points from 2021 on. Reading 2026's stored standings instead would hand the
  holdout up to about 48 sprint points the model never saw in training. (A stored standings row for round N already
  includes race N.)
- **A retirement keeps a position:** the database stores Jolpica's classified position for every car, retirements
  included, and `position_text` holds the place or a one-letter code (R retired, D disqualified, E excluded,
  W withdrew, F did not qualify, N not classified). Migration 002's comment (`NULL = DNF/DSQ`, 'Ret', 'DSQ') and some
  test fixtures (`tests/test_ingestion.py`, `tests/test_races_route.py`) show an older shape: don't build to them.
  Tell a non-finish from `status`, as `_is_dnf` and `_did_not_start` in `generate_knowledge.py` do; that also catches
  a classified retirement (a numbered place with status "Retired"). Keep non-finishes out of "average finish" or
  count them as a set value, but the same way every time. That's for the model's features: the blend's form keeps
  classified places, non-finishes included (its rules above), so it reproduces its table.
- **Rebrands break team history:** Toro Rosso, AlphaTauri, RB and Racing Bulls; Force India, Racing Point and Aston
  Martin; Renault and Alpine; Sauber, Alfa Romeo and Audi. Team form needs a lineage map, or it restarts at each
  name. 2026's new teams (Cadillac) have none.
- **Races with no results** (cancelled or not run yet) are skipped, never scored as every car retiring.
- **PostgREST returns at most 1,000 rows:** nine seasons of results are about 4,000. Page with `fetch_all`.
- **Never show a backtest prediction as one made before the race.** The March prediction log is only honest if
  `made` is right.
- **One row per race and model version:** `model_predictions` is unique on `(race_id, model_version)`. A backtest
  run must never overwrite a row made before the race: skip races that already have one, or the log loses the
  prediction it showed before lights out.
- **2026 is a reset** (new power units and aero): a model trained on 2018 to 2025 may transfer badly. That's why it's
  its own holdout; 2022's reset sits inside the walk-forward. The two-number check already shows it: form carried
  over from 2025 cut the winner pick from 67% to 52%. Give form features a "races since the last reset" companion,
  or count only races in the same rules era.
