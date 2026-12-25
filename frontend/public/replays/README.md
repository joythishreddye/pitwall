# Race replay files

One compact JSON file per race, served as they are: nothing transforms them at build or
request time.

- `<season>/index.json`: the season, the rounds with a replay and the circuits with an
  outline
- `<season>/<round>.json`: one race (two-digit round). Times `t` are seconds from lights
  out.
- `<season>/outlines/<circuitId>.json`: one circuit's outline, and the lap it came from

OpenF1 starts in 2023. A race before that has its lap times, stops and result (Jolpica)
and nothing else: no tyres, race control, weather, outline or lights-out time.

`checks.estimatedLaps` in a race's file lists lap times that are estimates: the source has
another car's time there (six laps at Bahrain in 2018), and the estimate is one that keeps
every place the source gives. The site tells those cars' places, not their gaps, from there
on.

## Sources and licence

The data comes from [OpenF1](https://openf1.org) and the
[Jolpica F1 API](https://github.com/jolpica/jolpica-f1), both
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). These files are
adaptations of that data and are shared under the same licence, not the MIT licence of
the code. See [DATA_LICENSE.md](../../../DATA_LICENSE.md).

## Rebuilding

The builder reads a local folder of raw responses from both APIs (its layout is described
at the top of `backend/scripts/build_replays.py`) and never goes to the network itself.
From `backend/`:

```bash
python scripts/build_replays.py <cache_dir> ../frontend/public/replays
python scripts/check_replays.py ../frontend/public/replays 2026
```

Don't edit the files by hand: rebuild them.
