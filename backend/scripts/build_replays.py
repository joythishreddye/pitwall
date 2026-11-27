"""Build replay files and circuit outlines from a local cache of raw Jolpica and OpenF1
data (brief 002).

The cache holds <cache>/openf1-sessions-race.json and one folder per round (01, 02 ...)
with jolpica-results.json, jolpica-laps.json, jolpica-pitstops.json and the OpenF1 files
(openf1-laps, -stints, -race_control, -weather, -location-lap).
<cache>/outlines/<circuitId>.json holds a lap of location samples for a circuit that
hasn't raced yet this season (from last season's race). Reading a cache keeps the build
off the network, so it runs the same in tests, by hand and during a live session's
OpenF1 block.

Usage: python scripts/build_replays.py <cache_dir> <out_dir>
Writes <out_dir>/<round>.json and <out_dir>/outlines/<circuitId>.json (compact) and
prints one line per file, its checks included. Writes nothing for a round with no
result. Exits 1 when any outline would be drawn mirrored.
"""

import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.replay.build import (
    RaceInput,
    build_replay,
    outline,
    race_session,
    track_direction,
)


def _read(folder: Path, name: str, default: Any) -> Any:
    p = folder / f"{name}.json"
    return json.loads(p.read_text()) if p.exists() else default


def _write(path: Path, body: dict[str, Any]) -> int:
    text = json.dumps(body, separators=(",", ":"))
    path.write_text(text)
    return len(text)


def _outline_from(loc: dict[str, Any], season: int) -> dict[str, Any] | None:
    if not loc.get("points"):
        return None
    return {
        "season": int(loc.get("season") or season),
        "session": loc.get("session") or "Race",
        "lap": loc.get("lap_number"),
        "driverNumber": str(loc.get("driver_number")),
    }


def main(cache: Path, out: Path) -> int:
    sessions = _read(cache, "openf1-sessions-race", [])
    (out / "outlines").mkdir(parents=True, exist_ok=True)
    mirrored = []
    for folder in sorted(p for p in cache.iterdir() if p.is_dir() and p.name.isdigit()):
        results = _read(folder, "jolpica-results", [])
        if not results or not results[0].get("Results"):
            continue
        race = results[0]
        loc = _read(folder, "openf1-location-lap", {})
        loc = loc if isinstance(loc, dict) else {}
        inp = RaceInput(
            results=race,
            laps=_read(folder, "jolpica-laps", []),
            pitstops=_read(folder, "jolpica-pitstops", []),
            session=race_session(sessions, race["date"]),
            openf1_laps=_read(folder, "openf1-laps", []),
            stints=_read(folder, "openf1-stints", []),
            race_control=_read(folder, "openf1-race_control", []),
            weather=_read(folder, "openf1-weather", []),
            outline_lap=loc.get("points", []),
            outline_from=_outline_from(loc, int(race["season"])),
        )
        replay = build_replay(inp)
        size = _write(out / f"{replay['round']:02d}.json", replay)
        c = replay["checks"]
        if c["trackDirection"] == "mirrored":
            mirrored.append(replay["circuitId"])
        if replay["track"]:
            _write(
                out / "outlines" / f"{replay['circuitId']}.json",
                {
                    "circuitId": replay["circuitId"],
                    "from": replay["trackFrom"],
                    "points": replay["track"],
                },
            )
        print(
            f"{replay['round']:02d} {replay['race']}: {size // 1024} KB, "
            f"{replay['laps']} laps, track {len(replay['track'])} pts "
            f"({c['trackDirection']}), rc {len(replay['rc'])}, "
            f"lights out {replay['lightsOutUtc']} ({c['lightsOutFrom']}), "
            f"stored start off {c.get('storedStartOffBy')} s, "
            f"result changes {replay['resultChanges']}"
        )
    extra = cache / "outlines"
    for p in sorted(extra.glob("*.json")) if extra.is_dir() else []:
        circuit_id = p.stem
        if (out / "outlines" / p.name).exists():
            continue  # this season's race already drew it
        loc = json.loads(p.read_text())
        points = outline(loc.get("points", []))
        direction = track_direction(circuit_id, points)
        if direction == "mirrored":
            mirrored.append(circuit_id)
        source = _outline_from(loc, 0)
        if points:
            _write(
                out / "outlines" / p.name,
                {"circuitId": circuit_id, "from": source, "points": points},
            )
        print(f"outline {circuit_id}: {len(points)} pts ({direction}), from {source}")
    if mirrored:
        print(f"MIRRORED outlines: {mirrored}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(Path(sys.argv[1]), Path(sys.argv[2])))
