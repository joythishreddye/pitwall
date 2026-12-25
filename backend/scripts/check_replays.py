"""Check the published replay files and outlines.

Usage: python scripts/check_replays.py <base> [season]
<base> is the folder the files ship in (frontend/public/replays) or the site that serves
them (https://pitwall-teal.vercel.app/replays). The script reads
<base>/<season>/index.json, then every replay file and outline it lists, and checks
each one's shape. It also checks that every circuit raced so far has an outline, that
every round listed in the index has its file, and that each file is its round's circuit
drawn with that circuit's outline. Prints one line per problem and exits
1 on any; prints one summary line and exits 0 when all are good.
"""

import json
import sys
from pathlib import Path
from typing import Any

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.replay.check import (
    index_problems,
    outline_problems,
    replay_problems,
)
from app.schedule import load_schedule

_UA = {"User-Agent": "pitwall-replay-check/0.1"}


def _refuse(constant: str) -> None:
    raise ValueError(f"{constant} isn't JSON a browser can parse")


def _parse(text: str) -> Any:
    return json.loads(text, parse_constant=_refuse)


def _reader(base: str, client: httpx.Client | None = None):
    """A function that reads one file under <base>, local or over HTTPS."""
    if base.startswith("https://"):
        http = client or httpx.Client(timeout=30, headers=_UA)

        def fetch(rel: str) -> Any:
            r = http.get(f"{base.rstrip('/')}/{rel}")
            r.raise_for_status()
            return _parse(r.text)

        return fetch
    if "://" in base:
        raise SystemExit("base must be a folder or an https:// address")
    root = Path(base)
    return lambda rel: _parse((root / rel).read_text())


def check(base: str, season: int, client: httpx.Client | None = None) -> list[str]:
    read = _reader(base, client)
    try:
        index = read(f"{season}/index.json")
    except (OSError, httpx.HTTPError, ValueError) as e:
        return [f"index.json: {e}"]
    problems = [f"index.json: {p}" for p in index_problems(index)]
    if problems:
        return problems
    if index["season"] != season:
        problems.append(f"index.json: season {index['season']} isn't {season}")
    # Empty for a season whose schedule the app doesn't ship (before 2026): its files
    # are then checked against its own outlines alone
    calendar = {r.round: r.circuit_ref for r in load_schedule(season)}
    raced = {calendar[n] for n in index["rounds"] if n in calendar}
    missing = sorted(raced - set(index["outlines"]))
    if missing:
        problems.append(f"index.json: no outline for {', '.join(missing)}")
    outlines: dict[str, Any] = {}  # circuit id -> its outline's points
    for circuit_id in index["outlines"]:
        name = f"{season}/outlines/{circuit_id}.json"
        try:
            body = read(name)
        except (OSError, httpx.HTTPError, ValueError) as e:
            problems.append(f"{name}: {e}")
            continue
        problems += [f"{name}: {p}" for p in outline_problems(body, circuit_id)]
        if isinstance(body, dict):
            outlines[circuit_id] = body.get("points")
    for n in index["rounds"]:
        name = f"{season}/{n:02d}.json"
        try:
            replay = read(name)
        except (OSError, httpx.HTTPError, ValueError) as e:
            problems.append(f"{name}: {e}")
            continue
        problems += [f"{name}: {p}" for p in replay_problems(replay)]
        if not isinstance(replay, dict):
            continue
        if replay.get("round") != n or replay.get("season") != season:
            problems.append(
                f"{name}: holds round {replay.get('round')} of {replay.get('season')}"
            )
        circuit_id = replay.get("circuitId")
        if calendar and circuit_id != calendar.get(n):
            problems.append(
                f"{name}: circuit {circuit_id!r}, but the calendar has "
                f"{calendar.get(n)!r} for round {n}"
            )
        elif replay.get("track") and replay["track"] != outlines.get(circuit_id):
            problems.append(f"{name}: its track isn't the outline of {circuit_id}")
    return problems


def main(argv: list[str]) -> int:
    if not argv:
        print("Usage: python scripts/check_replays.py <base> [season]")
        return 2
    base, season = argv[0], int(argv[1]) if len(argv) > 1 else 2026
    problems = check(base, season)
    for p in problems:
        print(p)
    if problems:
        return 1
    index = _reader(base)(f"{season}/index.json")
    print(
        f"{season}: {len(index['rounds'])} replay files and "
        f"{len(index['outlines'])} outlines, all good"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
