#!/usr/bin/env python3
"""Download the raw data the race page's lap files are built from, a season or a few
rounds of it, into the cache build_replays.py reads.

Usage (from backend/), after a race:
    python scripts/fetch_race_laps.py --season 2027 --rounds 1
    python scripts/build_replays.py race_cache/2027 ../frontend/public/replays
    python scripts/check_replays.py ../frontend/public/replays 2027
    python scripts/write_race_laps.py ../frontend/public/replays 2027
A cache holds one season, and the build adds every round in it to the season's files. A
new season's first race also needs its index in frontend/lib/race/files.ts.

No keys and no database: GETs only, from Jolpica and OpenF1, slower than their free
limits (500 an hour and 30 a minute), so a race takes about 3 minutes and a season an
hour. A file already in the cache isn't asked for again, so a run that was cut off picks
up where it stopped; --again asks for a round's files afresh, for a result the stewards
changed, and keeps the file it has when the new answer is shorter. A table a site says
it doesn't have ("no ... yet") is asked for again by the next run. One run at a time
fills a cache: a second one stops and says so. OpenF1 answers nobody without an account
from 30 minutes before a session until 30 minutes after it: wait, then run it again.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import sys
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date
from pathlib import Path
from typing import Any

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.replay.build import OPENF1_FROM, race_session

JOLPICA = "https://api.jolpi.ca/ergast/f1"
OPENF1 = "https://api.openf1.org/v1"
# Seconds between two calls to a host: 480 an hour, and 27 a minute
_GAP_S = {JOLPICA: 7.5, OPENF1: 2.2}
_ATTEMPTS = 5
_BACKOFF_S = 30
_PAGE = 100
# More rows than any race's table has: 78 laps of 26 cars are 2,028
_MOST_ROWS = 5000
# Days after a race when a table still empty is empty for good (no stops at Spa in 2021)
_SETTLED_DAYS = 3
CACHE = Path(__file__).resolve().parents[1] / "race_cache"


class Closed(RuntimeError):
    """OpenF1 is shut to everyone without an account while a session runs."""


class Busy(RuntimeError):
    """Another run is filling the same cache."""


@contextmanager
def _only_run(cache: Path) -> Iterator[None]:
    """The cache to itself. Two runs at once could each find a file missing, and the one
    with the shorter answer save last; they'd also go past the sites' limits together.
    The system lets go of the lock when a run ends, however it ends."""
    cache.mkdir(parents=True, exist_ok=True)
    with (cache / ".lock").open("w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as e:
            raise Busy(f"another run is filling {cache}: wait for it to end") from e
        yield


class Source:
    """Both sites' answers, one call at a time, spaced by each one's own gap."""

    def __init__(
        self,
        client: httpx.Client,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client, self._sleep, self._clock = client, sleep, clock
        self._last: dict[str, float] = {}

    def get(self, host: str, path: str, params: dict[str, Any]) -> Any:
        """One GET's JSON, None for a table the site says it doesn't have. A 429 or a
        server's error waits and tries again."""
        url = f"{host}/{path}"
        for attempt in range(1, _ATTEMPTS + 1):
            since = self._clock() - self._last.get(host, float("-inf"))
            if since < _GAP_S[host]:
                self._sleep(_GAP_S[host] - since)
            self._last[host] = self._clock()
            try:
                response = self._client.get(url, params=params)
            except httpx.TransportError as e:
                why = type(e).__name__
            else:
                if response.status_code == 404:
                    # OpenF1 says "No results found." of a table with no rows; Jolpica
                    # gives one with a total of 0
                    empty = host == OPENF1 and "No results found" in response.text
                    return [] if empty else None
                if host == OPENF1 and response.status_code == 401:
                    raise Closed("OpenF1 is closed while a session runs: try later")
                if response.status_code != 429 and response.status_code < 500:
                    response.raise_for_status()
                    return response.json()
                why = str(response.status_code)
            if attempt < _ATTEMPTS:
                print(f"{url}: {why}, waiting", flush=True)
                self._sleep(_BACKOFF_S * attempt)
        raise RuntimeError(f"{url} kept failing ({why})")

    def openf1(self, table: str, **params: Any) -> list[dict[str, Any]] | None:
        return self.get(OPENF1, table, params)

    def race(self, path: str, key: str) -> dict[str, Any] | None:
        """Every page of a race's Jolpica table, as one race: {} when it has no rows,
        None when Jolpica doesn't have the table. A lap's timings can run on to the
        next page."""
        race: dict[str, Any] | None = None
        offset = 0
        while True:
            body = self.get(JOLPICA, f"{path}/", {"limit": _PAGE, "offset": offset})
            if body is None and race is None:
                return None
            if body is None:  # half a table would pass for a whole one
                raise RuntimeError(f"{path} stopped at {offset}: run it again")
            data = body["MRData"]
            step, total = int(data["limit"]), int(data["total"])
            if step < 1 or total > _MOST_ROWS:
                raise RuntimeError(
                    f"{path} says {total} rows, {step} a page: not a race's table"
                )
            for page in data["RaceTable"]["Races"]:
                if race is None:
                    race = page
                elif key == "Laps":
                    _join_laps(race["Laps"], page["Laps"])
                else:
                    race[key] += page[key]
            offset += step
            if offset >= total:
                if (got := _rows(race or {})) < total:
                    raise RuntimeError(
                        f"{path} gave {got} of {total} rows: run it again"
                    )
                return race or {}


def _join_laps(laps: list[dict[str, Any]], more: list[dict[str, Any]]) -> None:
    by_number = {lap["number"]: lap for lap in laps}
    for lap in more:
        if known := by_number.get(lap["number"]):
            known["Timings"] += lap["Timings"]
        else:
            laps.append(lap)


def _rows(body: Any) -> int:
    """How much an answer holds: a race's timings, results or stops, a lap's points,
    or a plain list's own rows."""
    if isinstance(body, list):
        return sum(map(_rows, body)) if body and "raceName" in body[0] else len(body)
    if "Laps" in body:
        return sum(len(lap["Timings"]) for lap in body["Laps"])
    return len(body.get("Results") or body.get("PitStops") or body.get("points") or ())


def _outline_lap(
    source: Source, session: int, winner: str, laps: list[dict[str, Any]]
) -> dict[str, Any] | None:
    """The winner's quickest clean lap as positions, to draw the circuit from: not lap
    1 nor one out of the pits, and with a next lap to say when it ended. {} when no lap
    will do, None when OpenF1 doesn't have the positions."""
    mine = [
        lap
        for lap in laps
        if str(lap.get("driver_number")) == winner and lap.get("date_start")
    ]
    starts = {lap["lap_number"]: lap["date_start"] for lap in mine}
    clean = [
        lap
        for lap in mine
        if lap["lap_number"] > 1
        and lap["lap_number"] + 1 in starts
        and lap.get("lap_duration")
        and not lap.get("is_pit_out_lap")
    ]
    if not clean:
        return {}
    best = min(clean, key=lambda lap: lap["lap_duration"])
    n = best["lap_number"]
    # OpenF1 filters on the time without its zone, and reads "date>" as the parameter
    began, ended = (starts[k].replace("+00:00", "") for k in (n, n + 1))
    points = source.openf1(
        "location",
        **{
            "session_key": session,
            "driver_number": winner,
            "date>": began,
            "date<": ended,
        },
    )
    if not points:
        return None if points is None else {}
    return {
        "lap_number": n,
        "driver_number": winner,
        "points": [{"x": p["x"], "y": p["y"]} for p in points],
    }


def _save(path: Path, body: Any) -> None:
    """Whole or not at all: a file cut off part-way would be trusted by the next run."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix(f".{os.getpid()}.part")  # two runs never share one
    part.write_text(json.dumps(body))
    part.replace(path)


def _held(path: Path) -> Any:
    return json.loads(path.read_text()) if path.exists() else None


def fetch_round(
    source: Source,
    season: int,
    rnd: int,
    folder: Path,
    sessions: list[dict[str, Any]],
    again: bool = False,
    today: date | None = None,
) -> str:
    """Fill one round's folder and say in a few words what it holds."""
    settled = False
    fuller: list[str] = []

    def kept(name: str, fetch: Callable[[], Any]) -> Any:
        """A file's content, asked for when it isn't there. An empty or shorter answer
        never replaces a fuller one, and an empty one is kept only once the race is
        settled: until then the table may be on its way. No answer (None) is never
        kept, so the next run asks again."""
        path = folder / f"{name}.json"
        if again or not path.exists():
            body, held = fetch(), _held(path)
            if held and _rows(body or []) < _rows(held):
                fuller.append(name)
            elif body or (settled and body is not None):
                _save(path, body)
            elif not path.exists():
                return body
        return _held(path)

    def said(words: str) -> str:
        return words + (f", with the fuller {', '.join(fuller)} it had" * bool(fuller))

    def lacks(*names: str) -> str:
        """The tables with nothing in them, and those a later run asks for again."""
        there = {n: (folder / f"{n}.json").exists() for n in names}
        never = [n for n in names if there[n] and not _held(folder / f"{n}.json")]
        later = [n for n in names if not there[n]]
        return " and ".join(
            f"no {', '.join(some)}{yet}"
            for some, yet in ((never, ""), (later, " yet"))
            if some
        )

    result = kept(
        "jolpica-results", lambda: source.race(f"{season}/{rnd}/results", "Results")
    )
    if not result:
        return "no result yet"
    age = (today or date.today()) - date.fromisoformat(result["date"])
    settled = age.days > _SETTLED_DAYS
    for name, key in (("laps", "Laps"), ("pitstops", "PitStops")):

        def table(name: str = name, key: str = key) -> list[dict[str, Any]] | None:
            race = source.race(f"{season}/{rnd}/{name}", key)
            return race if race is None else [race] if race else []

        if not kept(f"jolpica-{name}", table) and not settled:
            return said(f"its result, but no {name} yet")
    session = race_session(sessions, result["date"])
    jolpica = ("jolpica-laps", "jolpica-pitstops")
    if session is None:
        later = "" if season < OPENF1_FROM else ", but no OpenF1 session yet"
        return said(f"{lacks(*jolpica) or 'lap times and stops'}{later}")
    key = session["session_key"]
    for name in ("laps", "stints", "race_control", "weather"):
        kept(f"openf1-{name}", lambda name=name: source.openf1(name, session_key=key))
    laps = folder / "openf1-laps.json"
    if laps.exists():
        winner = str(result["Results"][0]["number"])
        rows = json.loads(laps.read_text())
        kept("openf1-location-lap", lambda: _outline_lap(source, key, winner, rows))
    openf1 = ("laps", "stints", "race_control", "weather", "location-lap")
    return said(lacks(*jolpica, *(f"openf1-{n}" for n in openf1)) or "all of it")


def main(
    argv: list[str] | None = None,
    client: httpx.Client | None = None,
    sleep: Callable[[float], None] = time.sleep,
    today: date | None = None,
) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n\n")[0])
    parser.add_argument("--season", type=int, required=True)
    parser.add_argument("--rounds", type=int, nargs="+", help="every round without it")
    parser.add_argument("--cache", type=Path, default=CACHE)
    parser.add_argument("--again", action="store_true", help="ask for files it has")
    args = parser.parse_args(argv)

    cache = args.cache / str(args.season)
    try:
        with (
            _only_run(args.cache),
            client or httpx.Client(timeout=90, follow_redirects=True) as http,
        ):
            source = Source(http, sleep)
            sessions = (
                source.openf1("sessions", year=args.season, session_name="Race") or []
                if args.season >= OPENF1_FROM
                else []
            )
            listed = cache / "openf1-sessions-race.json"
            held = _held(listed) or []
            if len(sessions) >= len(held):
                _save(listed, sessions)
            else:  # an empty or shorter answer never replaces a fuller one
                sessions = held
            calendar = source.get(JOLPICA, f"{args.season}/races/", {"limit": _PAGE})
            races = calendar["MRData"]["RaceTable"]["Races"] if calendar else []
            wanted = set(args.rounds or [int(r["round"]) for r in races])
            for race in races:
                rnd = int(race["round"])
                if rnd in wanted:
                    folder = cache / f"{rnd:02d}"
                    has = fetch_round(
                        source, args.season, rnd, folder, sessions, args.again, today
                    )
                    print(f"{rnd:02d} {race['raceName']}: {has}", flush=True)
    except (Busy, Closed) as e:
        print(e)
        return 1
    if unknown := sorted(wanted - {int(r["round"]) for r in races}):
        print(f"{args.season} has no round {', '.join(map(str, unknown))}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
