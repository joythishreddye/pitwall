"""Build one race's replay file from its raw Jolpica and OpenF1 data.

Pure functions: the caller fetches (or reads a cache) and passes the decoded JSON in, so
the same code runs in tests, in the hand-run script and in the after-race refresh.

The file's one clock: every `t` is seconds from lights out. Cars sit on the outline by
lap progress, worked out from the lap times, so the file carries no location samples
beyond the outline itself.
"""

from __future__ import annotations

import math
import re
import statistics
from dataclasses import dataclass, field
from datetime import UTC, datetime
from itertools import accumulate
from typing import Any

from app.race_status import DID_NOT_START, did_not_start

SOURCES = "Jolpica (CC BY-NC-SA 4.0), OpenF1 (CC BY-NC-SA 4.0)"

# OpenF1's first season. An older race's file has its lap times and stops, from Jolpica,
# and none of what OpenF1 gives: tyres, race control, weather, the outline or the clock
OPENF1_FROM = 2023

# Lights out found from the cars' own timing may sit this far from the scheduled start
# before it's taken as a sign the timing is off (a long delay is real, a day out is not)
_START_WINDOW_S = (-10 * 60, 3 * 3600)
# How far the stored (Jolpica) start may be from the real one before the file flags it
_STORED_START_TOLERANCE_S = 15 * 60
# The outline keeps about this many points: enough for a smooth path, small enough for
# the file
_OUTLINE_POINTS = 160
_OUTLINE_SIZE = 1000
# A live position feed gives a new position in nearly every sample. Below this share
# of distinct samples the feed froze (Hungary 2026: 26 distinct in 307), and the lap
# would draw a crude polygon.
_LIVE_SHARE = 0.95

_PENALTY = re.compile(
    r"(\d+) SECOND TIME PENALTY FOR CAR (\d+) \((\w+)\)"
    r"(?: - (.*?))?(?: \(\d\d:\d\d:\d\d\))?$"
)

# Which way each circuit runs, by Jolpica circuit id: the Direction column of
# Wikipedia's "List of Formula One circuits" (read 2026-11-27, "accurate as of the 2026
# Mexico City Grand Prix"). An outline drawn the other way round on screen is mirrored.
# Suzuka is a figure of eight, so the sign of its area says nothing about its direction.
DIRECTION = {
    "albert_park": "clockwise",
    "americas": "anticlockwise",
    "bahrain": "clockwise",
    "baku": "anticlockwise",
    "catalunya": "clockwise",
    "hungaroring": "clockwise",
    "imola": "anticlockwise",
    "interlagos": "anticlockwise",
    "jeddah": "anticlockwise",
    "losail": "clockwise",
    "madring": "clockwise",
    "marina_bay": "anticlockwise",
    "miami": "anticlockwise",
    "monaco": "clockwise",
    "monza": "clockwise",
    "red_bull_ring": "clockwise",
    "rodriguez": "clockwise",
    "sepang": "clockwise",
    "shanghai": "clockwise",
    "silverstone": "clockwise",
    "spa": "clockwise",
    "suzuka": "figure of eight",
    "vegas": "anticlockwise",
    "villeneuve": "clockwise",
    "yas_marina": "anticlockwise",
    "zandvoort": "clockwise",
}


def seconds(text: str) -> float:
    """'1:23.456' or '83.456' or '1:02:03.4' as seconds."""
    total = 0.0
    for part in text.split(":"):
        total = total * 60 + float(part)
    return total


def instant(text: str) -> float:
    """An ISO 8601 instant (with Z or an offset) as Unix seconds."""
    dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.timestamp()


def iso(ts: float) -> str:
    return (
        datetime.fromtimestamp(ts, UTC)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


@dataclass
class RaceInput:
    """One race's raw data, as the sources return it (decoded JSON)."""

    results: dict[str, Any]  # Jolpica: the race object from results.json
    laps: list[dict[str, Any]]  # Jolpica: race objects from laps.json, every page
    pitstops: list[dict[str, Any]]  # Jolpica: race objects from pitstops.json
    session: dict[str, Any] | None = None  # OpenF1: the race session
    openf1_laps: list[dict[str, Any]] = field(default_factory=list)
    stints: list[dict[str, Any]] = field(default_factory=list)
    race_control: list[dict[str, Any]] = field(default_factory=list)
    weather: list[dict[str, Any]] = field(default_factory=list)
    outline_lap: list[dict[str, Any]] = field(default_factory=list)  # OpenF1 location
    # Where the outline lap came from ({season, session, lap, driver}): usually this
    # race's winner, but a race with too few location samples (Monaco 2026) uses another
    # session
    outline_from: dict[str, Any] | None = None


# ── Drivers, laps and stops ──────────────────────────────────────────────────


# A car a lap or more down at the flag: "Lapped" now, "+1 Lap" in older answers
_LAPS_DOWN = re.compile(r"\+\d+ Laps?")


def _status(result: dict[str, Any]) -> str:
    """How a car's race ended, in one word for a car laps down and one for a car that
    never started: before 2023 its fault stood here instead (Leclerc, on pole at Monaco
    in 2021: "Driveshaft")."""
    status = result["status"]
    if _LAPS_DOWN.fullmatch(status):
        return "Lapped"
    if did_not_start(
        {**result, "laps": int(result["laps"]), "position_text": result["positionText"]}
    ):
        return status if status in DID_NOT_START else "Did not start"
    return status


def _drivers(inp: RaceInput) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    for r in inp.results["Results"]:
        d = r["Driver"]
        out[d["driverId"]] = {
            "code": d.get("code") or d["familyName"][:3].upper(),
            "name": f"{d['givenName']} {d['familyName']}",
            "last": d["familyName"],
            "team": r["Constructor"]["name"],
            "teamId": r["Constructor"]["constructorId"],
            "number": r["number"],
            "pos": int(r["position"]),
            "grid": int(r["grid"]),
            "status": _status(r),
            "laps": int(r["laps"]),
            # The official race time in seconds over the car's own laps, penalties
            # included; None when Jolpica gives none (a car that didn't finish)
            "raceTime": int(r["Time"]["millis"]) / 1000 if r.get("Time") else None,
            "laptimes": [],
            "stops": [],
            "stints": [],
        }
    return out


class ReplayDataError(ValueError):
    """The raw data can't make a correct replay (a lap time missing, say)."""


# Laps the source wrote another car's time over, for cars it gives no race time to mend
# them from: the lap, the time stored, and an estimate. At Bahrain in 2018 six cars a
# lap down each have the next one's fastest lap, which puts Leclerc 9th for 20 laps he
# ran between 14th and 18th. The source's places on the later laps leave each lap a few
# seconds to be in; the estimate is that car's usual pace (or usual lap in or out of the
# pits) inside them. A lap the source has since put right is left alone.
_ESTIMATED: dict[tuple[int, int], dict[str, tuple[int, float, float]]] = {
    (2018, 2): {
        "perez": (32, 95.266, 100.6),
        "leclerc": (35, 95.075, 116.8),
        "stroll": (40, 95.058, 96.0),
        "brendon_hartley": (42, 94.563, 101.1),
        "grosjean": (44, 94.689, 96.5),
        "sirotkin": (47, 94.053, 95.4),
    },
}


def _estimate_laps(
    inp: RaceInput, drivers: dict[str, dict[str, Any]]
) -> list[dict[str, Any]]:
    """Put in the estimates for this race's laps, and return them for its checks."""
    race = int(inp.results["season"]), int(inp.results["round"])
    done = []
    for did, (n, stored, secs) in _ESTIMATED.get(race, {}).items():
        laps = drivers[did]["laptimes"] if did in drivers else []
        if len(laps) >= n and laps[n - 1] == stored:
            laps[n - 1] = secs
            done.append({"code": drivers[did]["code"], "lap": n, "secs": secs})
    return done


def _lap_times(inp: RaceInput, drivers: dict[str, dict[str, Any]]) -> int:
    """Fill each driver's lap times in lap order; return the race's lap count.

    Every lap a car completed needs a time, from lap 1 with no gap: a missing one would
    shift every later lap. Times beyond the laps the result credits are kept (the car
    did drive them) and listed by `extra_laps`.
    """
    by_lap: dict[int, dict[str, float]] = {}
    for race in inp.laps:
        for lap in race.get("Laps", []):
            n = int(lap["number"])
            for t in lap["Timings"]:
                secs = seconds(t["time"])
                if not math.isfinite(secs) or secs <= 0:
                    raise ReplayDataError(
                        f"{t['driverId']} has a bad time {t['time']!r} for lap {n}"
                    )
                by_lap.setdefault(n, {})[t["driverId"]] = secs
    for did, d in drivers.items():
        timed = sorted(n for n in by_lap if did in by_lap[n])
        gap = next((i for i, n in enumerate(timed, start=1) if n != i), None)
        if gap is not None:  # the first lap without a time
            raise ReplayDataError(f"{d['code']} has no lap time for lap {gap}")
        if len(timed) < d["laps"]:
            raise ReplayDataError(
                f"{d['code']} completed {d['laps']} laps but has times for {len(timed)}"
            )
        d["laptimes"] = [round(by_lap[n][did], 3) for n in timed]
    return max(by_lap) if by_lap else 0


def extra_laps(drivers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Cars with lap times beyond the laps the official result credits them with."""
    return [
        {"code": d["code"], "laps": d["laps"], "timed": len(d["laptimes"])}
        for d in drivers
        if len(d["laptimes"]) > d["laps"]
    ]


def _stay(text: str, lap: float) -> float | None:
    """A pit visit's seconds. A whole number is minutes when the lap was that long: the
    source drops the seconds of a stay of exactly 24 minutes ("24", Ricciardo's wait at
    Mugello in 2020), and gives every other visit its thousandths."""
    if not text:
        return None
    minutes = text.isdigit() and lap > int(text) * 60
    return round(seconds(text) * (60 if minutes else 1), 3)


def _stops(inp: RaceInput, drivers: dict[str, dict[str, Any]]) -> None:
    for race in inp.pitstops:
        for s in race.get("PitStops", []):
            d = drivers.get(s["driverId"])
            if d is None:
                continue
            lap = int(s["lap"])
            took = d["laptimes"][lap - 1] if 0 < lap <= len(d["laptimes"]) else 0
            d["stops"].append({"lap": lap, "dur": _stay(s.get("duration") or "", took)})
    for d in drivers.values():
        d["stops"].sort(key=lambda s: s["lap"])


def _stints(inp: RaceInput, drivers: dict[str, dict[str, Any]]) -> None:
    by_number = {d["number"]: d for d in drivers.values()}
    rows = sorted(inp.stints, key=lambda s: (s["driver_number"], s["stint_number"]))
    for s in rows:
        d = by_number.get(str(s["driver_number"]))
        if d is None or not s.get("lap_start") or not s.get("compound"):
            continue
        first = int(s["lap_start"])
        last = int(s.get("lap_end") or first)
        if last < first:  # swapped again before it drove a lap
            continue
        d["stints"].append(
            [first, last, s["compound"][0], int(s.get("tyre_age_at_start") or 0)]
        )


# A finisher's penalties add up to less than this
_MAX_PENALTY_S = 600

# A lap longer than this, for nearly every car at once, was a stoppage
_STOOD_S = 300
_NEARLY_ALL = 0.9


def _whole_hours(drivers: list[dict[str, Any]]) -> None:
    """Put back the hours the source drops from a lap that took longer than one: at
    Suzuka in 2022 the field waited two hours on lap 3, stored as 9:13. The official
    race time has them, so every finisher's laps add up to whole hours less than it.
    They go on each car's lap at that moment and on its stay in the pits, and only when
    the race shows no other stoppage: a second slow lap, or a second lap with nearly
    every car in the pits.
    """
    short = [
        d["raceTime"] - sum(d["laptimes"])
        for d in drivers
        if d["raceTime"] and len(d["laptimes"]) == d["laps"]
    ]
    hours = round(min(short, default=0) / 3600)
    if hours < 1 or any(not -1 < s - hours * 3600 < _MAX_PENALTY_S for s in short):
        return
    winner = min(drivers, key=lambda d: d["pos"])["laptimes"]
    stopped = []
    for n, lap in enumerate(winner):
        now = sum(winner[:n]) + lap / 2
        running = [at for d in drivers if (at := _lap_at(d["laptimes"], now))]
        waiting = [secs for _, secs in running if secs > _STOOD_S]
        if lap > _STOOD_S and len(waiting) >= _NEARLY_ALL * len(running):
            stopped.append(now)
    if len(stopped) != 1:
        return
    lap = winner.index(max(winner)) + 1
    for n in range(1, len(winner) + 1):
        ran = [d["stops"] for d in drivers if len(d["laptimes"]) >= n]
        stops = sum(any(s["lap"] == n for s in stops) for stops in ran)
        if abs(n - lap) > 1 and stops >= _NEARLY_ALL * len(ran):
            return
    for d in drivers:
        at = _lap_at(d["laptimes"], stopped[0])
        if at is None:
            continue
        n, secs = at
        d["laptimes"][n - 1] = round(secs + hours * 3600, 3)
        # A stop's lap is the one the car came in on: the line can come after it
        stays = [s for s in d["stops"] if s["dur"] and s["lap"] in (n - 1, n)]
        if stays:
            stay = max(stays, key=lambda s: s["dur"])
            stay["dur"] = round(stay["dur"] + hours * 3600, 3)


# Two times the source gives for one thing agree within this
_SAME_S = 0.0015


def _slips(short: float) -> list[float]:
    """What a finisher's lap times can be out by, when the official race time is `short`
    seconds longer: penalties come in fives, and the rest is the source's."""
    if abs(short - 5 * round(short / 5)) <= _SAME_S and short > -_SAME_S:
        return []
    fives = range(0, math.ceil(max(short, 0) / 5) + 1)
    return sorted((round(short - 5 * n, 3) for n in fives), key=abs)


def _mend_laps(
    inp: RaceInput, drivers: dict[str, dict[str, Any]]
) -> tuple[list[dict[str, Any]], int, dict[str, float]]:
    """Put right the lap times the source wrote over. In a few races up to 2022 its list
    of fastest laps is one car out, and each car's lap on that list holds another car's
    time: nine cars at Austin in 2022, so that a lap Vettel led went to Hamilton. The
    car's own time is what its other laps leave of its official race time, less any
    penalty, and the source's own places on every lap say which that was.

    Returns the laps put right, how many of the places still differ from the source's,
    and the seconds by which other cars' laps miss their race time.
    """
    times = {did: d["laptimes"] for did, d in drivers.items()}
    given: dict[int, dict[str, int]] = {}  # the source's place for each car, by lap
    for race in inp.laps:
        for lap in race.get("Laps", []):
            row = given.setdefault(int(lap["number"]), {})
            for t in lap["Timings"]:
                if t["driverId"] in drivers:
                    row[t["driverId"]] = int(t["position"])
    clocks = {did: list(accumulate(laps)) for did, laps in times.items()}

    def wrong(did: str, n: int, shift: float = 0) -> int:
        """How many cars this one is on the wrong side of at the end of lap `n`."""
        row, mine = given[n], clocks[did][n - 1] + shift
        behind = ((o, mine - clocks[o][n - 1]) for o in row if o != did)
        return sum(
            abs(by) > 0.0005 and (by > 0) != (row[did] > row[o]) for o, by in behind
        )

    def wrong_from(did: str, first: int, shift: float) -> int:
        return sum(
            wrong(did, n, shift) for n in given if n >= first and did in given[n]
        )

    slips = {
        did: found
        for did, d in drivers.items()
        if d["raceTime"] and len(times[did]) == d["laps"]
        if (found := _slips(round(d["raceTime"] - sum(times[did]), 3)))
    }
    # Each such car's lap on the list, and the times that lap may really have taken
    fastest: dict[str, tuple[int, list[float]]] = {}
    for r in inp.results["Results"]:
        did, listed = r["Driver"]["driverId"], r.get("FastestLap") or {}
        n = int(listed.get("lap") or 0)
        if did in slips and 1 <= n <= len(times[did]) and listed.get("Time"):
            if abs(seconds(listed["Time"]["time"]) - times[did][n - 1]) <= _SAME_S:
                own = [round(times[did][n - 1] + secs, 3) for secs in slips[did]]
                fastest[did] = n, own

    def anothers(did: str, n: int) -> bool:
        """Whether the car's time for lap `n` is another's, as stored or put right."""
        return any(
            abs(secs - times[did][n - 1]) <= _SAME_S
            for o in drivers
            if o != did and len(times[o]) >= n
            for m, own in [fastest.get(o, (0, []))]
            for secs in [times[o][n - 1], *(own if m == n else [])]
        )

    # Each starts from the smallest miss that some penalty would leave
    put = {
        did: (n, slips[did][0]) for did, (n, _) in fastest.items() if anothers(did, n)
    }
    if len(put) < 2:  # a list that's out is out for several; one could be chance
        put = {}
    for did, (n, secs) in put.items():
        clocks[did][n - 1 :] = [t + secs for t in clocks[did][n - 1 :]]
    for _ in range(3):  # what fits a car can change once its neighbours are right
        for did, (n, was) in put.items():
            secs = min(slips[did], key=lambda s: wrong_from(did, n, s - was))
            clocks[did][n - 1 :] = [t + secs - was for t in clocks[did][n - 1 :]]
            put[did] = n, secs
    for did, (n, secs) in put.items():
        times[did][n - 1] = round(times[did][n - 1] + secs, 3)
    codes = {did: d["code"] for did, d in drivers.items()}
    mended: list[dict[str, Any]] = []
    for did, (n, secs) in put.items():
        mended.append({"code": codes[did], "lap": n, "secs": secs})
        # What fits the places as well: five seconds away, a penalty more or less
        fits = {s: wrong_from(did, n, s - secs) for s in slips[did]}
        if as_well := [s for s in fits if s != secs and fits[s] == fits[secs]]:
            mended[-1]["or"] = as_well
    off = sum(wrong(did, n) > 0 for n, row in given.items() for did in row)
    uneven = {codes[did]: found[0] for did, found in slips.items() if did not in put}
    return mended, off, uneven


def _mend_race_times(drivers: list[dict[str, Any]]) -> None:
    """Replace an official race time that contradicts the official order, when the car's
    own laps agree with it: Alonso was eighth in Portugal in 2021 with a time that would
    have made him second, a minute and three seconds shorter than his laps."""
    ahead = None
    for d in sorted(drivers, key=lambda d: d["pos"]):
        if d["status"] not in ("Finished", "Lapped") or d["raceTime"] is None:
            continue
        if ahead and d["laps"] == ahead["laps"] and d["raceTime"] < ahead["raceTime"]:
            driven = round(sum(d["laptimes"]), 3)
            if len(d["laptimes"]) == d["laps"] and driven >= ahead["raceTime"]:
                d["raceTime"] = driven
        ahead = d


def _lap_at(laptimes: list[float], now: float) -> tuple[int, float] | None:
    """The lap a car was on `now` seconds into the race, and how long it took."""
    end = 0.0
    for n, secs in enumerate(laptimes, start=1):
        end += secs
        if end > now:
            return n, secs
    return None


# A stop longer than this happened under a red flag, with the cars stopped
_MAX_STOP_S = 60


def pit_loss(drivers: list[dict[str, Any]]) -> dict[str, Any] | None:
    """The median time in the pit lane, from Jolpica's stop durations (pit entry to
    exit), and the number of stops it's based on.

    It overstates what a stop really costs by the few seconds a car on track takes to
    cover the same stretch, which differs by circuit, so the page should say "about X s
    in the pit lane" rather than name the place a car rejoins. Red-flag tyre changes
    (over 60 s) and stops with no duration don't count. Lap times would give the true
    loss, but stops under a safety car or in changing weather swamp them: on the 2026
    races they gave Monaco 81 s and Mexico 72 s.
    """
    durs = [
        s["dur"]
        for d in drivers
        for s in d["stops"]
        if s["dur"] is not None and s["dur"] <= _MAX_STOP_S
    ]
    if not durs:
        return None
    return {"secs": round(statistics.median(durs), 1), "stops": len(durs)}


# ── The clock ────────────────────────────────────────────────────────────────


def lights_out(
    inp: RaceInput, drivers: dict[str, dict[str, Any]]
) -> tuple[float | None, str]:
    """Lights out as Unix seconds, and how it was found.

    From the cars' own timing: when each car started its first timed lap after lap 1
    (OpenF1) minus the time of the laps before it (Jolpica), the median over the field.
    That lap is lap 2 but for a feed that came in late (Miami 2025's starts at lap 25).
    It's checked against OpenF1's scheduled start; when the timing is missing or far
    off, the scheduled start is used.
    """
    scheduled = instant(inp.session["date_start"]) if inp.session else None
    by_number = {d["number"]: d for d in drivers.values()}
    first: dict[str, tuple[int, float]] = {}  # car number -> its first lap, and when
    for lap in inp.openf1_laps:
        number, n = str(lap.get("driver_number")), lap.get("lap_number")
        if not n or n < 2 or not lap.get("date_start"):
            continue
        if number not in first or n < first[number][0]:
            first[number] = (n, instant(lap["date_start"]))
    starts = [
        when - sum(by_number[number]["laptimes"][: n - 1])
        for number, (n, when) in first.items()
        if number in by_number and len(by_number[number]["laptimes"]) >= n - 1
    ]
    if starts:
        found = statistics.median(starts)
        lo, hi = _START_WINDOW_S
        if scheduled is None or lo <= found - scheduled <= hi:
            return found, "timing"
    if scheduled is not None:
        return scheduled, "scheduled"
    return None, "none"


def stored_start(results: dict[str, Any]) -> float | None:
    """The race start the database copies from Jolpica (its date and time), if it has a
    time."""
    if not results.get("time"):
        return None
    return instant(f"{results['date']}T{results['time']}")


# ── Race control and weather ─────────────────────────────────────────────────


# A race that starts behind the safety car gets no "SAFETY CAR DEPLOYED", and no word
# that it's coming in but how the cars then get away (Belgium 2025). 2026's feed says
# only that its lights are on, as it does for a formation lap (Malaysia, Zandvoort)
_STARTS_BEHIND = "RACE WILL START BEHIND THE SAFETY CAR"
_LIGHTS_ON = "SAFETY CAR LIGHTS ON"
_AWAY = ("ROLLING START", "STANDING START")
# A start is logged a second or so off the first lap's own clock; the shortest lap
# behind the safety car takes far longer than this
_FIRST_LAP_BEGUN_S = 30


def classify(row: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    """The kind of a race control message a race engineer would relay, or None to drop
    it."""
    msg = (row.get("message") or "").strip()
    cat, flag, scope = row.get("category"), row.get("flag"), row.get("scope")
    simple = {
        "RACE START": "start",
        # 2026's overtake mode, the battery boost that replaced DRS
        "OVERTAKE ENABLED": "overtake_on",
        "OVERTAKE DISABLED": "overtake_off",
    }
    if msg in simple:
        return simple[msg], {}
    if msg.startswith("RISK OF RAIN"):
        return "rainrisk", {}
    if msg == "RED FLAG - RACE SUSPENDED":  # sent with no flag field
        return "red", {}
    if msg.startswith("RACE WILL RESUME AT"):
        return "resume", {}
    if msg == _STARTS_BEHIND:
        return "sc", {}
    if msg == "LOW GRIP CONDITIONS":
        return "lowgrip", {}
    if msg == "NORMAL GRIP CONDITIONS":
        return "normalgrip", {}
    if cat == "SafetyCar":
        # 2026 writes VSC; the older wording spells it out
        if msg.startswith(("VSC DEPLOYED", "VIRTUAL SAFETY CAR DEPLOYED")):
            return "vsc", {}
        if msg.startswith(("VSC ENDING", "VIRTUAL SAFETY CAR ENDING")):
            return "vsc_end", {}
        if msg.startswith("SAFETY CAR DEPLOYED"):
            return "sc", {}
        if msg.startswith("SAFETY CAR IN THIS LAP"):
            return "sc_end", {}
        return None, {}
    if cat == "Flag" and scope == "Track" and flag in ("RED", "CHEQUERED", "GREEN"):
        return flag.lower(), {}
    if "PENALTY SERVED" not in msg:
        m = _PENALTY.search(msg)
        if m:
            reason = (m.group(4) or "").strip().lower()
            return "penalty", {
                "secs": int(m.group(1)),
                "code": m.group(3),
                "reason": reason,
            }
    return None, {}


# Words that show a stoppage happened, whatever the rest of the message says. Whole
# words: "CHEQUERED FLAG" holds the letters of "RED FLAG"
_STOPPAGES = {
    "red": re.compile(r"\bRED FLAG\b"),
    "vsc": re.compile(r"\b(?:VSC|VIRTUAL SAFETY CAR) DEPLOYED\b"),
    # Not "FORMATION LAP WILL BE STARTED BEHIND THE SAFETY CAR"
    "sc": re.compile(r"\bRACE\b.*\bSTART\w*\b.*\bBEHIND\b.*\bSAFETY CAR\b"),
}
# A message with one of these is about a stoppage, not the call for one
_ABOUT = ("INCIDENT", "STEWARDS", "INFRINGEMENT", "PENALTY")


def missed_stoppages(rows: list[dict[str, Any]]) -> list[str]:
    """The stoppage kinds a raw race control message calls in a wording `classify`
    doesn't read, or without a time: the file would drop that stoppage, even with
    another of its kind read.
    """
    calls = [r for r in rows if not any(w in (r.get("message") or "") for w in _ABOUT)]
    return [
        kind
        for kind, words in _STOPPAGES.items()
        if any(
            words.search(r.get("message") or "")
            and (classify(r)[0] != kind or not r.get("date"))
            for r in calls
        )
    ]


def _race_control(rows: list[dict[str, Any]], t0: float) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    # The safety car that may lead the race's first laps, until the messages settle it:
    # called for the race itself, or only seen with its lights on (a formation lap has
    # that too)
    ahead: dict[str, Any] | None = None
    called = False
    for row in sorted(rows, key=lambda r: r.get("date") or ""):
        if not row.get("date"):
            continue
        kind, extra = classify(row)
        msg = (row.get("message") or "").strip()
        t = round(instant(row["date"]) - t0, 1)
        if msg == _STARTS_BEHIND or (msg == _LIGHTS_ON and t < 0 and not ahead):
            # Called minutes before the lights
            ahead = {"t": max(t, 0.0), "lap": 1, "kind": "sc", "msg": msg}
            called = msg == _STARTS_BEHIND
            kind = None
        elif ahead and (msg in _AWAY or kind == "sc_end"):
            # It's called in once the race has begun, or the cars get away well into
            # the first lap or later: it led them until then. Before that it led only
            # the formation lap
            if t > (_FIRST_LAP_BEGUN_S if msg in _AWAY else 0):
                out.append(ahead)
                kind = "sc_end"
            ahead = None
        elif ahead and kind == "red":
            if t > 0:  # what starts after a stoppage isn't the race's own start
                if called:
                    out.append(ahead)
                ahead = None
            called = False  # stopped before the race began, the call may not stand
        elif kind == "sc" and t > 0 and not called:
            ahead = None  # sent out later on, so it wasn't out from the start
        if kind is None:
            continue
        out.append(
            {"t": t, "lap": row.get("lap_number"), "kind": kind, "msg": msg, **extra}
        )
    if ahead and called:
        out.append(ahead)
    return sorted(out, key=lambda e: e["t"])


def _weather(rows: list[dict[str, Any]], t0: float) -> list[list[Any]]:
    out = []
    for w in sorted(rows, key=lambda r: r.get("date") or ""):
        track = w.get("track_temperature")
        if not track or not w.get("date"):  # a 0.0 reading is a sensor glitch
            continue
        out.append(
            [
                round(instant(w["date"]) - t0),
                track,
                w.get("air_temperature"),
                w.get("rainfall"),
            ]
        )
    return out


# ── The outline ──────────────────────────────────────────────────────────────


def outline(points: list[dict[str, Any]]) -> list[list[float]]:
    """One lap's location samples as an outline on screen: at most 160 points in driving
    order, so the first point is the start / finish line and the order is the direction
    of travel. Scaled into 0..1000 with y pointing down (OpenF1's points up), never
    mirrored.
    """
    pts = [(p["x"], p["y"]) for p in points if p.get("x") or p.get("y")]
    if len(pts) < 3:
        return []
    pts = _one_lap(pts)
    keep = min(len(pts), _OUTLINE_POINTS)
    pts = [
        pts[i * len(pts) // keep] for i in range(keep)
    ]  # evenly spaced, the first kept
    xs, ys = [x for x, _ in pts], [y for _, y in pts]
    span = max(max(xs) - min(xs), max(ys) - min(ys)) or 1
    scale = _OUTLINE_SIZE / span
    top = max(ys)
    return [
        [round((x - min(xs)) * scale, 1), round((top - y) * scale, 1)] for x, y in pts
    ]


def _return_to_line(pts: list[tuple[float, float]]) -> int | None:
    """Where the car comes back to its first sample: the closest approach to it in the
    lap's last fifth, when that comes within 5% of the circuit's size. None when the
    samples never come back (a lap cut short).
    """
    if len(pts) < 5:
        return None
    end = min(
        range(len(pts) * 4 // 5, len(pts)), key=lambda i: math.dist(pts[i], pts[0])
    )
    xs, ys = [x for x, _ in pts], [y for _, y in pts]
    span = max(max(xs) - min(xs), max(ys) - min(ys))
    return end if math.dist(pts[end], pts[0]) <= 0.05 * span else None


def _one_lap(pts: list[tuple[float, float]]) -> list[tuple[float, float]]:
    """The samples up to the car's return to the first one (the lap's window runs a
    second past the line).
    """
    end = _return_to_line(pts)
    return pts[:end] if end else pts


def lap_closes(points: list[dict[str, Any]]) -> bool:
    """True when the samples cover a whole lap: they come back to where they started."""
    pts = [(p["x"], p["y"]) for p in points if p.get("x") or p.get("y")]
    return _return_to_line(pts) is not None


def feed_frozen(points: list[dict[str, Any]]) -> bool:
    """True when OpenF1's position feed froze on this lap: it kept repeating positions,
    so fewer than 95% of the samples are distinct.
    """
    xy = [(p.get("x"), p.get("y")) for p in points]
    return bool(xy) and len(set(xy)) < _LIVE_SHARE * len(xy)


def screen_area(points: list[list[float]]) -> float:
    """The shoelace area on screen (y down): positive when the lap runs clockwise."""
    n = len(points)
    return (
        sum(
            points[i][0] * points[(i + 1) % n][1]
            - points[(i + 1) % n][0] * points[i][1]
            for i in range(n)
        )
        / 2
    )


def track_direction(circuit_id: str, points: list[list[float]]) -> str:
    """'ok' when the outline runs the circuit's real way round on screen, 'mirrored'
    when it runs the other way, 'none' when there's no outline, and 'unchecked' for a
    figure of eight or an unlisted circuit.
    """
    if not points:
        return "none"
    real = DIRECTION.get(circuit_id)
    if real not in ("clockwise", "anticlockwise"):
        return "unchecked"
    drawn = "clockwise" if screen_area(points) > 0 else "anticlockwise"
    return "ok" if drawn == real else "mirrored"


# ── Positions, gaps and the official result ──────────────────────────────────


def order_at_lap(drivers: list[dict[str, Any]], lap: int) -> list[tuple[str, float]]:
    """The running order when the leader finishes `lap`: (code, gap to the leader in
    seconds) for each car that has completed it, from the summed lap times.
    """
    times = [
        (d["code"], sum(d["laptimes"][:lap]))
        for d in drivers
        if len(d["laptimes"]) >= lap
    ]
    times.sort(key=lambda x: x[1])
    if not times:
        return []
    lead = times[0][1]
    return [(code, round(t - lead, 3)) for code, t in times]


def line_order(drivers: list[dict[str, Any]]) -> list[str]:
    """The order cars crossed the line: more laps first, then the lower summed time.

    Only cars with a time for every lap they completed take part; the rest can't be
    placed. A car with more lap times than credited laps (checks.extraLaps) is placed
    on its credited laps.
    """
    timed = [d for d in drivers if d["laps"] > 0 and len(d["laptimes"]) >= d["laps"]]
    timed.sort(key=lambda d: (-d["laps"], sum(d["laptimes"][: d["laps"]])))
    return [d["code"] for d in timed]


def result_changes(drivers: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The cars the official result puts behind where they crossed the line: the
    stewards' changes after the flag, for the engineer to call out.

    Each entry: the code, the place crossed in (among the timed cars), the official
    place, and the seconds added when the official time shows them (finishers only):
    penalties come in fives, and an odd second is the source's lap times.
    A car is listed when a car that crossed behind it is officially ahead, so a
    disqualification ahead doesn't hide its penalty; cars that moved up because of
    someone else's penalty aren't listed.
    """
    order = line_order(drivers)
    timed = {d["code"]: d for d in drivers if d["code"] in set(order)}
    official = sorted(timed.values(), key=lambda d: d["pos"])
    place = {d["code"]: i for i, d in enumerate(official, start=1)}
    changes = []
    for crossed, code in enumerate(order, start=1):
        if all(place[behind] > place[code] for behind in order[crossed:]):
            continue
        d = timed[code]
        added = None
        if d["raceTime"] is not None:
            more = d["raceTime"] - sum(d["laptimes"][: d["laps"]])
            added = 5.0 * round(more / 5)
        changes.append(
            {"code": code, "crossed": crossed, "official": d["pos"], "addedSecs": added}
        )
    return changes


# ── The file ─────────────────────────────────────────────────────────────────


def build_replay(inp: RaceInput) -> dict[str, Any]:
    """One race's replay file, plus `checks` on its start."""
    drivers = _drivers(inp)
    laps = _lap_times(inp, drivers)
    estimated = _estimate_laps(inp, drivers)
    _stops(inp, drivers)
    _whole_hours(list(drivers.values()))
    mended, off, uneven = _mend_laps(inp, drivers)
    _mend_race_times(list(drivers.values()))
    _stints(inp, drivers)
    t0, how = lights_out(inp, drivers)
    ordered = sorted(drivers.values(), key=lambda d: d["pos"])

    circuit_id = inp.results["Circuit"]["circuitId"]
    if feed_frozen(inp.outline_lap):
        raise ReplayDataError("the position feed froze on the outline lap")
    track = outline(inp.outline_lap)
    rc = _race_control(inp.race_control, t0) if t0 is not None else []
    missed = missed_stoppages(inp.race_control) if t0 is not None else []
    if missed:
        raise ReplayDataError(
            f"race control has a {', '.join(map(repr, missed))} the file would drop"
        )
    checks: dict[str, Any] = {
        "lightsOutFrom": how,
        "trackDirection": track_direction(circuit_id, track),
        "extraLaps": extra_laps(ordered),
    }
    if estimated:
        checks["estimatedLaps"] = estimated
    if mended:
        checks["mendedLaps"] = mended
    if off:
        checks["placesOff"] = off
    if uneven:
        checks["unevenLaps"] = uneven
    stored = stored_start(inp.results)
    if t0 is not None and stored is not None:
        off = round(stored - t0)
        checks["storedStartOffBy"] = off
        checks["storedStartWrong"] = abs(off) > _STORED_START_TOLERANCE_S

    return {
        "race": inp.results["raceName"],
        "circuit": inp.results["Circuit"]["circuitName"],
        "circuitId": circuit_id,
        "date": inp.results["date"],
        "season": int(inp.results["season"]),
        "round": int(inp.results["round"]),
        "laps": laps,
        "sessionKey": inp.session.get("session_key") if inp.session else None,
        "lightsOutUtc": iso(t0) if t0 is not None else None,
        "pitLoss": pit_loss(ordered),
        "drivers": ordered,
        "resultChanges": result_changes(ordered),
        "track": track,
        "trackFrom": inp.outline_from,
        "rc": rc,
        "weather": _weather(inp.weather, t0) if t0 is not None else [],
        "checks": checks,
        "sources": SOURCES,
    }


def race_session(
    sessions: list[dict[str, Any]], race_date: str
) -> dict[str, Any] | None:
    """The OpenF1 race session (never a sprint) held on Jolpica's race date, else the
    day before it, else the day after. A race late in the evening in the Americas
    starts on the next UTC day, and some stored dates are a day early (as the
    2024 Las Vegas row was). Races are a week apart, so a day either way can't reach the
    next one.
    """
    day = datetime.fromisoformat(race_date).date()
    by_offset: dict[int, dict[str, Any]] = {}
    for s in sessions:
        if s.get("is_cancelled") or s.get("session_name", "Race") != "Race":
            continue
        start = datetime.fromisoformat(s["date_start"].replace("Z", "+00:00")).date()
        by_offset.setdefault((day - start).days, s)
    return next((by_offset[k] for k in (0, 1, -1) if k in by_offset), None)
