"""A race's lap facts, small enough to ship with the backend: one file per race, made
from its replay file by scripts/write_race_laps.py.

`digest` is a pure function from a replay file to `RaceLaps`; `load_race_laps` reads a
stored one. A race with no file has no lap facts, which is never an error.
"""

from __future__ import annotations

import json
import logging
import statistics
from collections.abc import Callable
from functools import cache, lru_cache, partial
from itertools import accumulate, pairwise
from operator import itemgetter
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, ValidationError

logger = logging.getLogger(__name__)

DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "race_laps"


class _Frozen(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Stop(_Frozen):
    lap: int
    # Tyre letters (S, M, H, I, W); None when unknown
    before: str | None
    after: str | None
    # Made while the race was stopped. A lapped car's lap may be before the flag's
    red_flag: bool
    # Out again on the tyres it came in on: a penalty, or the whole field led through
    # the pit lane (Azerbaijan 2026, lap 36)
    same_tyres: bool
    # Not a stop, whatever the tyres: "field" when every car came through on that lap,
    # led by the safety car (Portugal 2021, laps 2 and 3), and "quick" where nobody
    # logged the tyres and it was out again well before a stop would be
    through: Literal["field", "quick"] | None
    # Whole minutes in the pit lane, when that was over a minute and no red flag's wait:
    # a repair (Alonso, Australia 2026, 16 minutes on the tyres he came in on)
    minutes: int | None


class DriverLaps(_Frozen):
    code: str
    name: str
    last: str
    grid: int  # 0 is a start from the pit lane
    finish: int  # the official place
    status: str
    # Still driving when the winner finished. A car that broke down in the last tenth of
    # the race is classified, and one disqualified may have stopped long before
    took_flag: bool
    laps: int  # the laps the official result credits
    # Seconds the stewards added after the flag, when that cost the driver places
    added: float | None
    place: list[int]  # at the end of lap 1, 2, ...
    # Seconds to the leader at the end of lap 1, 2, ...; None when lapped or stopped. To
    # the millisecond, since two drivers' gap is told as the difference of theirs
    gap: list[float | None]
    stops: list[Stop]
    # False when no stop is listed, though one of its laps took a minute more than the
    # others' (Ricciardo at Spa in 2018, eight minutes in his garage). Stored only then
    stops_listed: bool = True


class Leader(_Frozen):
    code: str
    first: int
    last: int


class RaceLaps(_Frozen):
    season: int
    round: int
    race: str
    laps: int
    leaders: list[Leader]
    # Whether race control's messages are known: without them no period below means
    # nothing is known, not that nothing happened; a red flag is then what the lap times
    # show (`_stood_still`)
    race_control: bool
    # First and last lap of each period
    safety_car: list[tuple[int, int]]
    virtual_safety_car: list[tuple[int, int]]
    red_flag: list[tuple[int, int]]
    drivers: list[DriverLaps]  # in finishing order
    # Minutes a red flag before the first lap held up the start (Belgium 2025). Stored
    # only when there was one
    start_held: int | None = None


def _line_times(drivers: list[dict[str, Any]]) -> dict[str, list[float]]:
    """When each car finished each lap, in seconds from lights out."""
    out = {}
    for d in drivers:
        total, times = 0.0, []
        for lap in d["laptimes"]:
            total += lap
            times.append(round(total, 3))
        out[d["code"]] = times
    return out


def _orders(times: dict[str, list[float]], laps: int) -> list[list[str]]:
    """The codes in running order at the end of each lap, among the cars that did it.
    Of two with the same time to the thousandth, the one ahead a lap before stays ahead
    (Azerbaijan 2024, lap 10)."""
    out: list[list[str]] = []
    order = list(times)
    for n in range(laps):
        still = [c for c in order if len(times[c]) > n]
        order = sorted(still, key=lambda c: times[c][n])
        out.append(order)
    return out


def _leaders(orders: list[list[str]]) -> list[Leader]:
    runs: list[list[Any]] = []
    for lap, order in enumerate(orders, start=1):
        if runs and runs[-1][0] == order[0]:
            runs[-1][2] = lap
        else:
            runs.append([order[0], lap, lap])
    return [Leader(code=c, first=a, last=b) for c, a, b in runs]


# A stop this long on the laps before a red flag's was spent waiting it out: the car is
# laps down
_RED_FLAG_STOP_S = 300

# Longer than any pass through a pit lane or change of tyres: a repair
_LONG_STOP_S = 60

# Where nobody knows the tyres, a visit this much shorter than the race's usual stop
# never stood still: a drive-through, or the field led through behind the safety car (91
# of 94 such visits in the 2023 to 2026 races kept their tyres)
_DROVE_THROUGH_S = 3

# On a lap every running car came through the pit lane, one within this many seconds of
# the middle visit only drove through: in the 2023 to 2026 races, with the tyres known,
# the cars that stood still took 4.7 or more. (Australia 2025 lists new sets for a few
# that came through as fast as the rest: the source's slip)
_WITH_FIELD_S = 4
_FIELD = 5  # fewer cars than this aren't a field

# A car's second visit in a stoppage, out and in again before the restart, takes this
# many times the race's usual stop or more (1.4 to 4 in the 2023 to 2026 races); a
# change of tyres straight after the restart takes about one
_SECOND_VISIT = 1.35

# How far down a car may be and still be told as waiting out the race's red flag
_LAPS_DOWN = 5

# Behind the safety car the leader's laps run up to about 1.45 times the race's usual
# one; the crawl to a standing restart, about 1.8 and more
_CRAWL = 1.5

# What race control sends to end each kind of period
_ENDS = {"sc": "sc_end", "vsc": "vsc_end", "red": "resume"}


def _stoppages(
    rc: list[dict[str, Any]], laps: int, home: float
) -> dict[str, list[tuple[int, int]]]:
    """The first and last lap of each safety car (`sc`), virtual safety car (`vsc`) and
    red flag (`red`) period. One that race control never ended ran until the next kind
    took over, or to the end of the race. What came after the chequered flag stopped
    nothing (Australia 2023 showed a red flag a minute later), or after the first car
    was `home`, in seconds, in the one file without that flag (Italy 2023)."""
    out: dict[str, list[tuple[int, int]]] = {kind: [] for kind in _ENDS}
    kind, start = None, 0

    def close(end: int) -> None:
        periods = out[kind]
        if periods and start <= periods[-1][1]:  # out again on the lap it came in
            periods[-1] = (periods[-1][0], end)
        else:
            periods.append((start, end))

    over = next((row["t"] for row in rc if row["kind"] == "chequered"), None)
    for row in rc:
        # With no chequered flag, only a race stopped for good shows one a lap later
        for_good = over is None and (row["lap"] or 0) > laps
        late = row["t"] > (home if over is None else over) and not for_good
        if not row["lap"] or row["t"] < 0 or late:
            continue
        lap = min(row["lap"], laps)
        if row["kind"] in _ENDS and row["kind"] != kind:
            if kind:
                close(lap)
            kind, start = row["kind"], lap
        elif kind and row["kind"] == _ENDS[kind]:
            close(lap)
            kind = None
    if kind:
        close(laps)
    return out


# A lap this long was a stoppage, not a slow lap, when this share of the cars had one
_STOOD_STILL_S = 600
_NEARLY_ALL = 0.9


def _stood_still(drivers: list[dict[str, Any]], laps: int) -> list[tuple[int, int]]:
    """The stoppages of a race whose race control nobody kept, as its lap times show
    them: a car was on a lap of over ten minutes, and five minutes into it so was nearly
    every other, whichever lap that was for it. The laps around the leader's, since when
    the race was stopped and when it ran again isn't known closer than that. All 13 red
    flags of 2023 to 2026 show like that, and nothing else does."""
    # Each car's laps: (its place in the list, the lap, its start, its end), in seconds
    # from lights out
    runs = []
    for car, d in enumerate(drivers):
        ends = [0.0, *accumulate(d["laptimes"])]
        runs.append([(car, n, *ab) for n, ab in enumerate(pairwise(ends), start=1)])
    winner = min((r for r in runs if len(r) >= laps), key=lambda r: r[-1][3])
    # The winner's own laps first, then anyone's: the line crosses the pit lane, and can
    # split one car's wait in two
    rest = (lap for r in runs if r is not winner for lap in r)
    out, told = [], set()
    for _, _, start, end in [*winner, *sorted(rest, key=itemgetter(2))]:
        now = start + _RED_FLAG_STOP_S
        # Once the winner is home, a long lap is a car's own repair
        if end - start <= _STOOD_STILL_S or now >= winner[-1][3]:
            continue
        running = [lap for r in runs for lap in r if lap[2] <= now < lap[3]]
        waiting = {(car, n) for car, n, a, b in running if b - a > _STOOD_STILL_S}
        # The same stoppage, seen from another car: some car's lap was told of already,
        # and so was most cars', or the lap before it, since the line can split a wait.
        # After a lap raced in between, it's another stoppage
        on = {(car, n) for car, n in waiting if {(car, n), (car, n - 1)} & told}
        seen = waiting & told and 2 * len(on) > len(waiting)
        if len(waiting) >= _NEARLY_ALL * len(running) and not seen:
            told |= waiting
            lead = max(n for _, n in waiting)
            out.append((max(1, lead - 1), min(lead + 1, laps)))
    return sorted(out)


def _laps_without_gaps(
    drivers: list[dict[str, Any]], reds: list[tuple[int, int]], laps: int
) -> set[int]:
    """The laps whose gaps a red flag distorts: from the flag's to the restart's, and
    on while the field crawls to its grid places."""
    out = {lap for a, b in reds for lap in range(a, b + 1)}
    if not out:
        return out
    usual = statistics.median(t for d in drivers for t in d["laptimes"])
    for _, resumed in reds:
        for lap in range(resumed + 1, laps + 1):
            times = [
                d["laptimes"][lap - 1] for d in drivers if len(d["laptimes"]) >= lap
            ]
            if min(times) <= _CRAWL * usual:
                break
            out.add(lap)
    return out


def _tyre(stint: list[Any] | None) -> str | None:
    """A stint's tyre letter; OpenF1 stores some as unknown."""
    return stint[2] if stint and stint[2] in "SMHIW" else None


def _same_set(
    old: list[Any] | None, new: list[Any] | None, red_flag: bool = False
) -> bool:
    """Whether a stint went on with the last one's tyres: the same compound, as old as
    they were by then. A race's first set may be a lap older, the formation lap's; any
    other lap's difference is another used set (Antonelli, Zandvoort 2025, lap 53).
    Around a red flag the source's laps slip by one, so there it takes more to call a
    set a new one."""
    if not old or not new or old[2] != new[2]:
        return False
    out_by = new[3] - (old[3] + old[1] - old[0] + 1)
    if red_flag or old[0] == 1:
        return (out_by == 0 and new[3] > 0) or (
            out_by in ((-1, 1) if red_flag else (1,)) and new[3] >= 2
        )
    return out_by == 0 and new[3] > 0


def _first_lap_on(drivers: list[dict[str, Any]]) -> int:
    """0 when the source counts a race's new sets of tyres from the lap of the stop
    itself, 1 when from the lap after: whichever fits more of the stops."""
    fits = [
        sum(
            any(stint[0] == stop["lap"] + add for stint in d["stints"][1:])
            for d in drivers
            for stop in d["stops"]
        )
        for add in (0, 1)
    ]
    return 0 if fits[0] > fits[1] else 1


def _sets(
    driver: dict[str, Any], lap: int, first_lap_on: int
) -> tuple[list[Any] | None, list[Any] | None]:
    """The set of tyres a car came in on at a stop on `lap` and the one it left on,
    None where no set begins there."""
    stints = driver["stints"]
    k = next((n for n, s in enumerate(stints) if n and s[0] == lap + first_lap_on), 0)
    return (stints[k - 1], stints[k]) if k else (None, None)


def _led_through(
    drivers: list[dict[str, Any]], laps: int, first_lap_on: int
) -> dict[int, float]:
    """The laps on which every running car came through the pit lane, each with the
    middle visit's seconds: the safety car led them through, past a blocked straight.
    Not a lap on which half of them or more are known to have changed tyres. One car in
    ten may have come in and stayed: for over a minute on the source's list or, off it,
    with a next lap over five minutes longer than theirs, which no car on the track has
    (Ricciardo at Spa in 2018). A visit listed without its time could be either, so
    with one the lap isn't counted."""

    def changed(driver: dict[str, Any], lap: int) -> bool:
        old, new = _sets(driver, lap, first_lap_on)
        return new is not None and not _same_set(old, new)

    def visit(driver: dict[str, Any], lap: int) -> float | None:
        for s in driver["stops"]:
            if s["lap"] == lap and 0 < (s["dur"] or 0) <= _LONG_STOP_S:
                return s["dur"]
        return None

    def stayed(driver: dict[str, Any], lap: int, most: float) -> bool:
        after = driver["laptimes"][lap : lap + 1]
        return after > [most] or any(
            s["lap"] == lap and (s["dur"] or 0) > _LONG_STOP_S for s in driver["stops"]
        )

    led = {}
    for lap in range(1, laps + 1):
        running = [d for d in drivers if len(d["laptimes"]) >= lap]
        after = [d["laptimes"][lap] for d in running if len(d["laptimes"]) > lap]
        most = (statistics.median_low(after) if after else 0) + _RED_FLAG_STOP_S
        visits = [visit(d, lap) for d in running]
        field = [
            d
            for d, seconds in zip(running, visits, strict=True)
            if seconds or not stayed(d, lap, most)
        ]
        through = [seconds for seconds in visits if seconds]
        if len(through) < max(_FIELD, _NEARLY_ALL * len(running), len(field)):
            continue
        if 2 * sum(changed(d, lap) for d in field) < len(field):
            led[lap] = statistics.median_low(through)
    return led


def _stops(
    driver: dict[str, Any],
    reds: list[tuple[int, int]],
    first_lap_on: int,
    laps_known: bool,
    usual: float,
    led: dict[int, float],
    waited: Callable[[int, int], bool],
) -> list[Stop]:
    """A driver's stops with the tyres before and after each, unknown where no set of
    tyres begins at the stop. A red flag's are the wait itself, on its own laps or the
    few before, where a car laps down waits, and a second visit after it on its laps
    (out and in again before the restart: longer than the race's `usual` stop). A stop
    before the car's wait is a pit stop, however long, and so is a long repair in a race
    that ran on. When race control isn't known, and so neither are the flag's own laps
    (`laps_known`), a car with no wait on record has no stop under the flag. `waited`
    says whether the car was there to wait out the flag of those laps. `led` has the
    laps the whole field came through on, and their middle visit."""
    stints, stops = driver["stints"], driver["stops"]
    second_visit = _SECOND_VISIT * (usual or _LONG_STOP_S)

    # Each red flag and the car's wait in it: the longest of its long stays in reach,
    # but for one an earlier flag has taken
    waits: dict[tuple[int, int], int | None] = {}
    for a, b in reds:
        reach = [
            i
            for i, s in enumerate(stops)
            if (s["dur"] or 0) > _RED_FLAG_STOP_S
            and a - _LAPS_DOWN <= s["lap"] <= b
            and i not in waits.values()
            and waited(a, b)
        ]
        waits[a, b] = max(reach, key=lambda i: stops[i]["dur"], default=None)
    out = []
    for i, stop in enumerate(stops):
        lap = stop["lap"]
        seconds = stop["dur"] or 0
        old, new = _sets(driver, lap, first_lap_on)
        red = any(
            i == wait
            or (
                a <= lap <= b
                and (not seconds or seconds >= second_visit)
                and (i > wait if wait is not None else laps_known)
            )
            for (a, b), wait in waits.items()
        )
        through: Literal["field", "quick"] | None = None
        if 0 < seconds <= led.get(lap, -_WITH_FIELD_S) + _WITH_FIELD_S:
            through = "field"
        elif not stints and 0 < seconds < usual - _DROVE_THROUGH_S:
            through = "quick"
        out.append(
            Stop(
                lap=lap,
                before=_tyre(old),
                after=_tyre(new),
                red_flag=red,
                same_tyres=_same_set(old, new, red),
                through=through,
                minutes=round(seconds / 60)
                if not red and seconds > _LONG_STOP_S
                else None,
            )
        )
    return out


def _start_held(rc: list[dict[str, Any]]) -> int | None:
    """Minutes from a red flag before the first lap to the start, when race control
    then gave a new time for it; a flag on the laps to the grid needn't delay it."""
    before = [e for e in rc if e["t"] < 0 and e["kind"] in ("red", "resume")]
    kinds = [e["kind"] for e in before]
    if "red" not in kinds or "resume" not in kinds[kinds.index("red") :]:
        return None
    return round(-before[kinds.index("red")]["t"] / 60)


def digest(replay: dict[str, Any]) -> RaceLaps:
    """The lap facts of one replay file (app/replay/build.py makes those).

    A car's place at the end of a lap is the rank of its summed lap times among the cars
    that completed it. The last lap's gap is the official one, so a winning margin never
    has two values.
    """
    drivers = replay["drivers"]
    laps = replay["laps"]
    times = _line_times(drivers)
    orders = _orders(times, laps)
    places = [{c: i for i, c in enumerate(o, start=1)} for o in orders]
    # When the first car home took the flag, on the road
    flag = min(t[laps - 1] for t in times.values() if len(t) >= laps)
    stoppages = _stoppages(replay["rc"], laps, flag)
    if not replay["rc"]:
        stoppages["red"] = _stood_still(drivers, laps)
    no_gap = _laps_without_gaps(drivers, stoppages["red"], laps)
    winner = min(drivers, key=lambda d: d["pos"], default=None)
    lap_times = [d["laptimes"] for d in drivers]
    added = {r["code"]: r["addedSecs"] for r in replay["resultChanges"]}
    first_lap_on = _first_lap_on(drivers)
    quick = [s["dur"] for d in drivers for s in d["stops"] if 0 < (s["dur"] or 0) <= 60]
    usual = statistics.median_low(quick or [0])
    led = _led_through(drivers, laps, first_lap_on)

    def waited(driver: dict[str, Any], a: int, b: int) -> bool:
        """Nobody waits out a flag that ends the race, or one shown after the car was
        out: before the leader began the flag's lap."""
        mine = times[driver["code"]]
        began = min(t[a - 2] for t in times.values() if len(t) >= a - 1) if a > 1 else 0
        return not a == b == laps and bool(mine) and mine[-1] > began

    # From a lap whose time is an estimate on, a car's place is known but not its gap
    guessed = {
        e["code"]: e["lap"] for e in replay.get("checks", {}).get("estimatedLaps", [])
    }

    def listed(driver: dict[str, Any]) -> bool:
        """Whether the source's stops can be all a car made: it has some, or no lap of
        its own that a stoppage doesn't explain ran far past the others'."""
        red = {lap for a, b in stoppages["red"] for lap in range(a - _LAPS_DOWN, b + 2)}
        return bool(driver["stops"]) or not any(
            took > _LONG_STOP_S + statistics.median_low(on)
            for lap, took in enumerate(driver["laptimes"], start=1)
            if lap not in red
            and (on := [t[lap - 1] for t in lap_times if len(t) >= lap])
        )

    def gap(driver: dict[str, Any], lap: int) -> float | None:
        if lap == laps:
            if driver["raceTime"] is None or winner["raceTime"] is None:
                return None
            return round(driver["raceTime"] - winner["raceTime"], 3)
        mine = times[driver["code"]][lap - 1]
        if lap >= guessed.get(driver["code"], laps + 1):
            return None
        if lap in no_gap or mine >= times[orders[lap][0]][lap]:
            return None  # stopped, or the leader had already done another lap
        behind = mine - times[orders[lap - 1][0]][lap - 1]
        # A lapped car waits out a red flag on an earlier lap of its own
        return round(behind, 3) if behind < _RED_FLAG_STOP_S else None

    return RaceLaps(
        season=replay["season"],
        round=replay["round"],
        race=replay["race"],
        laps=laps,
        leaders=_leaders(orders),
        race_control=bool(replay["rc"]),
        safety_car=stoppages["sc"],
        virtual_safety_car=stoppages["vsc"],
        red_flag=stoppages["red"],
        start_held=_start_held(replay["rc"]),
        drivers=[
            DriverLaps(
                code=d["code"],
                name=d["name"],
                last=d["last"],
                grid=d["grid"],
                finish=d["pos"],
                status=d["status"],
                took_flag=bool(d["laptimes"]) and times[d["code"]][-1] >= flag,
                laps=d["laps"],
                added=added.get(d["code"]),
                place=[places[n][d["code"]] for n in range(len(d["laptimes"]))],
                gap=[gap(d, n) for n in range(1, len(d["laptimes"]) + 1)],
                stops=_stops(
                    d,
                    stoppages["red"],
                    first_lap_on,
                    bool(replay["rc"]),
                    usual,
                    led,
                    partial(waited, d),
                ),
                stops_listed=listed(d),
            )
            for d in sorted(drivers, key=lambda d: d["pos"])
        ],
    )


@cache
def seasons_with_laps(data_dir: Path = DATA_DIR) -> tuple[int, ...]:
    """Every season with lap facts, oldest first."""
    return tuple(sorted(int(d.name) for d in data_dir.iterdir() if d.name.isdigit()))


@lru_cache(maxsize=16)
def race_names(season: int, data_dir: Path = DATA_DIR) -> dict[int, str]:
    """The names of a season's races that have lap facts, by round. A file that can't
    be read is left out, and logged."""
    names = {}
    for file in sorted((data_dir / str(season)).glob("*.json")):
        try:
            race = json.loads(file.read_text())
            names[int(race["round"])] = str(race["race"])
        except (OSError, ValueError, KeyError, TypeError):
            logger.exception("Couldn't read a race's name in %s", file)
    return names


@lru_cache(maxsize=64)
def load_race_laps(season: int, rnd: int, data_dir: Path = DATA_DIR) -> RaceLaps | None:
    """A race's stored lap facts, or None when it has no file (or one that can't be
    read, which is logged)."""
    file = data_dir / str(season) / f"{rnd}.json"
    if not file.is_file():
        return None
    try:
        return RaceLaps.model_validate_json(file.read_text())
    except (OSError, ValidationError, UnicodeDecodeError):
        logger.exception("Couldn't read the lap facts in %s", file)
        return None
