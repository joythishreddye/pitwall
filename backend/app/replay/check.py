"""Shape checks for the published replay files and outlines.

Each function returns a list of problems, empty when the file is good, so a check script
can report every problem in every file at once.
"""

from __future__ import annotations

import math
import re
from typing import Any

from app.replay.build import DIRECTION, OPENF1_FROM, track_direction

RC_KINDS = {
    "start",
    "overtake_on",
    "overtake_off",
    "rainrisk",
    "lowgrip",
    "normalgrip",
    "vsc",
    "vsc_end",
    "sc",
    "sc_end",
    "red",
    "resume",
    "chequered",
    "green",
    "penalty",
}
# A finisher's penalties add up to less than this
_MAX_PENALTY_S = 600

_DATE = re.compile(r"^\d{4}-\d\d-\d\d$")
_INSTANT = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
_COMPOUNDS = {"S", "M", "H", "I", "W", "U", "T"}  # U/T: OpenF1's UNKNOWN and TEST
# A circuit id names an outline file, so it may hold only these
_CIRCUIT_ID = re.compile(r"[a-z0-9_]+")


def _number(v: Any) -> bool:
    """A finite number: browsers can't parse NaN or Infinity in JSON."""
    return isinstance(v, int | float) and not isinstance(v, bool) and math.isfinite(v)


def _int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _number_or_none(v: Any) -> bool:
    return v is None or _number(v)


def points_problems(points: Any, circuit_id: str) -> list[str]:
    """An outline: 3 to 160 [x, y] points inside 0..1000, never mirrored."""
    if not isinstance(points, list) or not 3 <= len(points) <= 160:
        return [f"track has {len(points) if isinstance(points, list) else 'no'} points"]
    bad = [p for p in points if not (isinstance(p, list) and len(p) == 2)]
    if bad or not all(_number(v) and 0 <= v <= 1000 for p in points for v in p):
        return ["track points must be [x, y] pairs inside 0..1000"]
    if track_direction(circuit_id, points) == "mirrored":
        return [f"track is mirrored: {circuit_id} runs {DIRECTION[circuit_id]}"]
    return []


def _driver_problems(d: Any, race_laps: int) -> list[str]:
    if not isinstance(d, dict):
        return ["a driver isn't an object"]
    code = d.get("code")
    out = []
    for key in ("code", "name", "last", "team", "teamId", "number", "status"):
        if not isinstance(d.get(key), str) or not d.get(key):
            out.append(f"{code}: {key} missing")
    for key in ("pos", "grid", "laps"):
        if not _int(d.get(key)) or d[key] < 0:
            out.append(f"{code}: {key} must be a whole number")
    if not _number_or_none(d.get("raceTime")):
        out.append(f"{code}: raceTime must be seconds or null")
    laptimes = d.get("laptimes")
    if not isinstance(laptimes, list) or not all(
        _number(t) and t > 0 for t in laptimes
    ):
        out.append(f"{code}: laptimes must be positive seconds")
    elif _int(d.get("laps")) and not d["laps"] <= len(laptimes) <= race_laps:
        out.append(f"{code}: {len(laptimes)} lap times for {d['laps']} laps")
    if "best" in d and not (_number(d["best"]) and d["best"] > 0):
        out.append(f"{code}: best must be positive seconds")
    stops = d.get("stops")
    if not isinstance(stops, list) or not all(
        isinstance(s, dict)
        and _int(s.get("lap"))
        and (s.get("dur") is None or _number(s["dur"]))
        for s in stops
    ):
        out.append(f"{code}: stops must be {{lap, dur}}")
    stints = d.get("stints")
    if not isinstance(stints, list) or not all(
        isinstance(s, list)
        and len(s) == 4
        and _int(s[0])
        and _int(s[1])
        and s[0] <= s[1]
        and s[2] in _COMPOUNDS
        and _int(s[3])
        for s in stints
    ):
        out.append(f"{code}: stints must be [firstLap, lastLap, compound, tyreAge]")
    return out


def _time_problems(winner: dict[str, Any]) -> list[str]:
    """The winner's laps make the official race time, but for a penalty: the source
    drops the hours from a lap that took longer than one."""
    times, total = winner.get("laptimes"), winner.get("raceTime")
    if (
        not _number(total)
        or not isinstance(times, list)
        or not all(map(_number, times))
    ):
        return []
    short = round(total - sum(times))
    if -1 <= short < _MAX_PENALTY_S:
        return []
    return [f"the winner's laps add up to {short} s less than the official race time"]


def _rc_entry(e: Any) -> bool:
    return (
        isinstance(e, dict)
        and _number(e.get("t"))
        and e.get("kind") in RC_KINDS
        and isinstance(e.get("msg"), str)
    )


def _penalty(e: dict[str, Any]) -> bool:
    return (
        _int(e.get("secs"))
        and isinstance(e.get("code"), str)
        and isinstance(e.get("reason"), str)
    )


def _result_change(c: Any) -> bool:
    return (
        isinstance(c, dict)
        and isinstance(c.get("code"), str)
        and _int(c.get("crossed"))
        and _int(c.get("official"))
        and _number_or_none(c.get("addedSecs"))
    )


def _without_openf1(r: dict[str, Any]) -> list[str]:
    """A race before OpenF1's first season claims nothing that only OpenF1 knows."""
    held = [
        k for k in ("lightsOutUtc", "sessionKey", "track", "rc", "weather") if r.get(k)
    ]
    drivers = r.get("drivers")
    if isinstance(drivers, list) and any(
        d.get("stints") for d in drivers if isinstance(d, dict)
    ):
        held.append("stints")
    return [f"{k} in a season OpenF1 doesn't cover" for k in held]


def replay_problems(r: Any) -> list[str]:
    """One race's replay file: what the race page reads."""
    if not isinstance(r, dict):
        return ["the file isn't an object"]
    out = []
    old = _int(r.get("season")) and r["season"] < OPENF1_FROM
    if old:
        out += _without_openf1(r)
    for key in ("race", "circuit", "circuitId", "sources"):
        if not isinstance(r.get(key), str) or not r.get(key):
            out.append(f"{key} missing")
    if "CC BY-NC-SA 4.0" not in str(r.get("sources")):
        out.append("sources must credit CC BY-NC-SA 4.0")
    if not isinstance(r.get("date"), str) or not _DATE.match(r["date"]):
        out.append("date must be YYYY-MM-DD")
    for key in ("season", "round", "laps"):
        if not _int(r.get(key)) or r[key] < 1:
            out.append(f"{key} must be a whole number above 0")
    if r.get("sessionKey") is not None and not _int(r["sessionKey"]):
        out.append("sessionKey must be a whole number or null")
    lights = r.get("lightsOutUtc")
    if lights is not None and not (isinstance(lights, str) and _INSTANT.match(lights)):
        out.append("lightsOutUtc must be an ISO instant in UTC or null")
    loss = r.get("pitLoss")
    if loss is not None and not (
        isinstance(loss, dict) and _number(loss.get("secs")) and _int(loss.get("stops"))
    ):
        out.append("pitLoss must be {secs, stops} or null")
    drivers = r.get("drivers")
    laps = r["laps"] if _int(r.get("laps")) else 0
    if not isinstance(drivers, list) or not drivers:
        out.append("drivers missing")
    else:
        for d in drivers:
            out += _driver_problems(d, laps)  # no car drives more laps than the race
        places = [d.get("pos") for d in drivers if isinstance(d, dict)]
        if places != list(range(1, len(drivers) + 1)):
            out.append("drivers must be in official order, places 1 to N")
        leader = drivers[0] if isinstance(drivers[0], dict) else {}
        if leader.get("laps") != laps:
            out.append("the winner must have completed every lap")
        out += _time_problems(leader)
    changes = r.get("resultChanges")
    if not isinstance(changes, list) or not all(map(_result_change, changes)):
        out.append("resultChanges must be {code, crossed, official, addedSecs}")
    if not old:
        out += points_problems(r.get("track"), str(r.get("circuitId")))
    rc = r.get("rc")
    if not isinstance(rc, list) or not all(map(_rc_entry, rc)):
        out.append("rc must be {t, lap, kind, msg} with a known kind")
    else:
        if [e["t"] for e in rc] != sorted(e["t"] for e in rc):
            out.append("rc must be in time order")
        if not all(_penalty(e) for e in rc if e["kind"] == "penalty"):
            out.append("a penalty in rc needs secs, code and reason")
    weather = r.get("weather")
    if not isinstance(weather, list) or not all(
        isinstance(w, list)
        and len(w) == 4
        and _number(w[0])
        and all(map(_number_or_none, w[1:]))
        for w in weather
    ):
        out.append("weather must be [t, track, air, rain] samples")
    checks = r.get("checks")
    if not isinstance(checks, dict):
        out.append("checks missing")
    else:
        if checks.get("trackDirection") == "mirrored":
            out.append("checks say the track is mirrored")
        if not old and checks.get("lightsOutFrom") != "timing":
            # race control and the weather would sit minutes off the lap clock
            out.append("lights out must come from the cars' timing")
    return out


def outline_problems(o: Any, circuit_id: str) -> list[str]:
    """One circuit's outline file."""
    if not isinstance(o, dict):
        return ["the file isn't an object"]
    out = []
    if o.get("circuitId") != circuit_id:
        out.append(f"circuitId {o.get('circuitId')!r} isn't {circuit_id!r}")
    src = o.get("from")
    if not (isinstance(src, dict) and _int(src.get("season")) and src.get("session")):
        out.append("from must say the season and session of the lap")
    return out + points_problems(o.get("points"), circuit_id)


def index_problems(ix: Any) -> list[str]:
    """The season's index: the rounds with a replay and the circuits with an outline."""
    if not isinstance(ix, dict):
        return ["the index isn't an object"]
    out = []
    if not _int(ix.get("season")):
        out.append("season missing")
    rounds = ix.get("rounds")
    if (
        not isinstance(rounds, list)
        or not rounds
        or not all(_int(n) and n > 0 for n in rounds)
    ):
        out.append("rounds must be a list of round numbers")
    elif rounds != sorted(set(rounds)):
        out.append("rounds must be sorted with no repeats")
    outlines = ix.get("outlines")
    if not isinstance(outlines, list) or not all(
        isinstance(c, str) and _CIRCUIT_ID.fullmatch(c) for c in outlines
    ):
        out.append("outlines must be a list of circuit ids")
    return out
