"""Build replay files and circuit outlines from a local cache of raw Jolpica and OpenF1
data.

The cache holds <cache>/openf1-sessions-race.json and one folder per round (01, 02 ...)
with jolpica-results.json, jolpica-laps.json, jolpica-pitstops.json and the OpenF1 files
(openf1-laps, -stints, -race_control, -weather, -location-lap).
<cache>/outlines/<circuitId>.json holds a lap of location samples, with the season and
session it came from, for a circuit that hasn't raced yet this season or whose race
lap can't draw it (the position feed froze, as at Hungary 2026). Reading a cache keeps
the build off the network, so it runs the same in tests, by hand and during a live
session's OpenF1 block.

Usage: python scripts/build_replays.py <cache_dir> <out_dir>
A cache holds one season. Builds every file first and prints one line per file, its
checks included. Then, only if every round built and no outline would be drawn mirrored,
writes <out_dir>/<season>/<round>.json (two-digit round),
<out_dir>/<season>/outlines/<circuitId>.json and <out_dir>/<season>/index.json (the
season, its rounds and its outlines), all compact; otherwise writes nothing and exits 1.
The index also keeps the season's files already there and not in the cache, so a cache
with one new race adds it to the season.
A round with no result is skipped. The Jolpica files are required for a round with a
result; the OpenF1 ones are optional (the file's checks say what was missing). A season
before 2023 has none, so its files hold lap times and stops alone.
"""

import json
import re
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.replay.build import (
    OPENF1_FROM,
    RaceInput,
    ReplayDataError,
    build_replay,
    feed_frozen,
    lap_closes,
    outline,
    race_session,
    track_direction,
)

_REQUIRED = ("jolpica-laps", "jolpica-pitstops")
# A circuit id names an output file, so it may hold only these (Jolpica's ids do)
_SAFE_ID = re.compile(r"[a-z0-9_]+")


def _read(folder: Path, name: str, default: Any) -> Any:
    p = folder / f"{name}.json"
    return json.loads(p.read_text()) if p.exists() else default


def _outline_from(loc: dict[str, Any], season: int | None) -> dict[str, Any] | None:
    """Where an outline lap came from. A round's own lap defaults to its race's season
    and the race; a cached outline must name its season.
    """
    if not loc.get("points"):
        return None
    year = str(loc.get("season") or "").strip() or season
    try:
        year = int(year) if year else None
    except ValueError:
        year = None
    if not year:
        raise ReplayDataError("the outline lap doesn't say its season")
    driver = loc.get("driver_number")
    return {
        "season": year,
        "session": str(loc.get("session") or "").strip() or "Race",
        "lap": loc.get("lap_number"),
        "driverNumber": None if driver is None else str(driver),
    }


# OpenF1 samples a car about 3.7 times a second, so a lap has 270 or more
_MIN_SAMPLES = 200


def _draws(points: list[dict[str, Any]]) -> bool:
    """A lap that draws an outline: enough samples, a live feed, and a whole lap (it
    comes back to where it started).
    """
    return (
        len(points) >= _MIN_SAMPLES
        and lap_closes(points)
        and bool(outline(points))
        and not feed_frozen(points)
    )


def _safe_id(circuit_id: Any) -> str:
    if not isinstance(circuit_id, str) or not _SAFE_ID.fullmatch(circuit_id):
        raise ReplayDataError(f"unsafe circuit id {circuit_id!r}")
    return circuit_id


def _race(
    folder: Path,
    race: dict[str, Any],
    sessions: list[Any],
    extras: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    missing = [n for n in _REQUIRED if not (folder / f"{n}.json").exists()]
    if missing:
        raise ReplayDataError(f"missing {', '.join(missing)}")
    circuit_id = _safe_id(race["Circuit"]["circuitId"])
    loc = _read(folder, "openf1-location-lap", {})
    loc = loc if isinstance(loc, dict) else {}
    source = _outline_from(loc, int(race["season"]))
    if not _draws(loc.get("points", [])):
        # the round's own lap can't draw the circuit: use the cached lap for it
        other = extras.get(circuit_id, {})
        if _draws(other.get("points", [])):
            loc, source = other, _outline_from(other, None)
        elif loc.get("points"):
            raise ReplayDataError(
                f"the outline lap can't draw the circuit (a frozen feed, too few "
                f"samples or part of a lap), and the cache has no other lap for "
                f"{circuit_id}"
            )
    return build_replay(
        RaceInput(
            results=race,
            laps=_read(folder, "jolpica-laps", []),
            pitstops=_read(folder, "jolpica-pitstops", []),
            session=race_session(sessions, race["date"]),
            openf1_laps=_read(folder, "openf1-laps", []),
            stints=_read(folder, "openf1-stints", []),
            race_control=_read(folder, "openf1-race_control", []),
            weather=_read(folder, "openf1-weather", []),
            outline_lap=loc.get("points", []),
            outline_from=source,
        )
    )


def _extras(cache: Path, failed: list[str]) -> dict[str, dict[str, Any]]:
    """The cached outline laps by circuit id; an unsafe file name is a failure."""
    folder = cache / "outlines"
    out = {}
    for p in sorted(folder.glob("*.json")) if folder.is_dir() else []:
        try:
            out[_safe_id(p.stem)] = json.loads(p.read_text())
        except ReplayDataError as e:
            failed.append(f"outline {p.name}: {e}")
    return out


def main(cache: Path, out: Path) -> int:
    sessions = _read(cache, "openf1-sessions-race", [])
    files: dict[str, dict[str, Any]] = {}  # path under out_dir -> body
    failed: list[str] = []
    seasons: set[int] = set()
    rounds: list[int] = []
    extras = _extras(cache, failed)
    for folder in sorted(p for p in cache.iterdir() if p.is_dir() and p.name.isdigit()):
        results = _read(folder, "jolpica-results", [])
        if isinstance(results, dict):  # one race on its own, as the fixtures hold it
            results = [results]
        if not results or not results[0].get("Results"):
            continue
        try:
            replay = _race(folder, results[0], sessions, extras)
        except ReplayDataError as e:
            failed.append(f"round {folder.name}: {e}")
            print(f"{folder.name} FAILED: {e}")
            continue
        c = replay["checks"]
        if c["trackDirection"] == "mirrored":
            failed.append(f"round {folder.name}: {replay['circuitId']} is mirrored")
        openf1 = replay["season"] >= OPENF1_FROM
        if openf1 and c["trackDirection"] == "none":
            failed.append(f"round {folder.name}: no outline for {replay['circuitId']}")
        if openf1 and c["lightsOutFrom"] != "timing":
            # the race control and weather clock would sit minutes off the lap clock
            failed.append(
                f"round {folder.name}: lights out from {c['lightsOutFrom']}, "
                f"not the cars' timing"
            )
        seasons.add(replay["season"])
        rounds.append(replay["round"])
        files[f"{replay['round']:02d}.json"] = replay
        if replay["track"]:
            files[f"outlines/{replay['circuitId']}.json"] = {
                "circuitId": replay["circuitId"],
                "from": replay["trackFrom"],
                "points": replay["track"],
            }
        print(
            f"{replay['round']:02d} {replay['race']}: "
            f"{len(json.dumps(replay, separators=(',', ':'))) // 1024} KB, "
            f"{replay['laps']} laps, track {len(replay['track'])} pts "
            f"({c['trackDirection']}, from {replay['trackFrom']}), "
            f"rc {len(replay['rc'])}, "
            f"lights out {replay['lightsOutUtc']} ({c['lightsOutFrom']}), "
            f"stored start off {c.get('storedStartOffBy')} s, "
            f"extra laps {c['extraLaps']}, result changes {replay['resultChanges']}, "
            f"mended laps {c.get('mendedLaps', [])}, "
            f"places unlike the source's {c.get('placesOff', 0)}, "
            f"laps that don't make the race time {c.get('unevenLaps', {})}"
        )
    for circuit_id, loc in extras.items():
        if f"outlines/{circuit_id}.json" in files:
            continue  # a race in this run drew it
        try:
            if not _draws(loc.get("points", [])):
                raise ReplayDataError(
                    "its lap can't draw the circuit (a frozen feed, too few samples "
                    "or part of a lap)"
                )
            source = _outline_from(loc, None)
        except ReplayDataError as e:
            failed.append(f"outline {circuit_id}: {e}")
            continue
        points = outline(loc.get("points", []))
        direction = track_direction(circuit_id, points)
        if direction == "mirrored":
            failed.append(f"outline {circuit_id} mirrored")
        if points:
            files[f"outlines/{circuit_id}.json"] = {
                "circuitId": circuit_id,
                "from": source,
                "points": points,
            }
        print(f"outline {circuit_id}: {len(points)} pts ({direction}), from {source}")
    if len(seasons) > 1:
        failed.append(f"more than one season in the cache: {sorted(seasons)}")
    if not rounds and not failed:
        failed.append("no round with a result")
    season = min(seasons, default=0)
    folder = out / str(season)
    before = {int(p.stem) for p in folder.glob("*.json") if p.stem.isdigit()}
    drawn = {f"outlines/{p.name}" for p in (folder / "outlines").glob("*.json")}
    # written last, so it never lists a file that isn't there yet
    files["index.json"] = {
        "season": season,
        "rounds": sorted(before | set(rounds)),
        "outlines": sorted(
            n.removeprefix("outlines/").removesuffix(".json")
            for n in drawn | set(files)
            if n.startswith("outlines/")
        ),
    }
    texts = {}
    for name, body in files.items():
        try:  # browsers can't parse NaN or Infinity, so no file may hold one
            texts[name] = json.dumps(body, separators=(",", ":"), allow_nan=False)
        except ValueError:
            failed.append(f"{name}: a number that isn't finite")
    if failed:
        print(f"NOTHING WRITTEN: {failed}")
        return 1
    (folder / "outlines").mkdir(parents=True, exist_ok=True)
    for name, text in texts.items():
        (folder / name).write_text(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), Path(sys.argv[2])))
