# Replay builder fixtures

Recorded on 2026-11-27 from Jolpica and OpenF1 (both CC BY-NC-SA 4.0), then trimmed by hand-run scripts:

- `brazil-2026/`: the 2026 Brazilian Grand Prix (round 20, OpenF1 session 11412), cut to 7 cars and every lap.
  NOR won; VER; LAW; LEC crossed the line ahead of LAW and a 5 s penalty put him behind; HAM was lapped; STR
  retired after 30 laps; BOT didn't start. OpenF1 laps keep laps 1 and 2 only (lights out needs lap 2's start).
  Race control keeps every message the builder relays plus 4 it drops. Weather keeps the first 6 samples, and the
  outline lap keeps only `x` and `y`.
- `outlines/`: one lap of location samples (`x`, `y` only), with the season and session it came from, for two more circuits: Monaco 2026 (qualifying lap 27,
  since its race has too few samples) and Las Vegas 2026 (the winner's lap).

`brazil-2026-expected.json` is the builder's output for `brazil-2026/`. Its key values are checked by hand in
`test_replay_build.py`; the whole file guards against anything else changing.
