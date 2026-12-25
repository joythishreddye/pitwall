"""The replay builder : a recorded race becomes its replay
file, and every outline runs its circuit's real way round on screen."""

import copy
import importlib.util
import json
import math
import shutil
import sys
from itertools import pairwise
from pathlib import Path
from typing import Any

import pytest

from app.replay.build import (
    _AWAY,
    DIRECTION,
    RaceInput,
    ReplayDataError,
    _mend_laps,
    _mend_race_times,
    _race_control,
    _status,
    _stay,
    build_replay,
    classify,
    feed_frozen,
    instant,
    iso,
    lap_closes,
    lights_out,
    line_order,
    missed_stoppages,
    order_at_lap,
    outline,
    pit_loss,
    race_session,
    result_changes,
    screen_area,
    track_direction,
)
from app.replay.check import replay_problems

FIXTURES = Path(__file__).parent / "fixtures" / "replay"
BRAZIL = FIXTURES / "brazil-2026"


def _load(name: str) -> Any:
    return json.loads((BRAZIL / f"{name}.json").read_text())


def _brazil(**changes: Any) -> RaceInput:
    loc = _load("openf1-location-lap")
    inp = RaceInput(
        results=_load("jolpica-results"),
        laps=_load("jolpica-laps"),
        pitstops=_load("jolpica-pitstops"),
        session=_load("openf1-session"),
        openf1_laps=_load("openf1-laps"),
        stints=_load("openf1-stints"),
        race_control=_load("openf1-race_control"),
        weather=_load("openf1-weather"),
        outline_lap=loc["points"],
        outline_from={
            "season": 2026,
            "session": "Race",
            "lap": loc["lap_number"],
            "driverNumber": loc["driver_number"],
        },
    )
    for key, value in changes.items():
        setattr(inp, key, value)
    return inp


@pytest.fixture(scope="module")
def replay() -> dict[str, Any]:
    return build_replay(_brazil())


def _driver(replay: dict[str, Any], code: str) -> dict[str, Any]:
    return next(d for d in replay["drivers"] if d["code"] == code)


# ── The whole file ───────────────────────────────────────────────────────────


def test_the_recorded_race_becomes_the_expected_replay_file(
    replay: dict[str, Any],
) -> None:
    expected = json.loads((FIXTURES / "brazil-2026-expected.json").read_text())
    assert replay == expected


def test_the_file_has_every_field_the_page_reads(replay: dict[str, Any]) -> None:
    for key in (
        "race",
        "circuit",
        "date",
        "round",
        "laps",
        "sessionKey",
        "lightsOutUtc",
        "sources",
    ):
        assert replay[key] is not None, key
    assert replay["race"] == "Brazilian Grand Prix"
    assert (replay["season"], replay["round"], replay["laps"]) == (2026, 20, 71)
    assert replay["sessionKey"] == 11412
    assert "CC BY-NC-SA 4.0" in replay["sources"]
    for d in replay["drivers"]:
        for key in (
            "code",
            "name",
            "last",
            "team",
            "teamId",
            "number",
            "pos",
            "grid",
            "status",
        ):
            assert d[key] is not None, (d["code"], key)
        assert len(d["laptimes"]) == d["laps"]


def test_the_file_stays_small() -> None:
    full = build_replay(_brazil())
    assert len(json.dumps(full, separators=(",", ":"))) < 30_000


# ── Positions, gaps, stops and stints ────────────────────────────────────────


def test_positions_and_gaps_come_from_the_summed_lap_times(
    replay: dict[str, Any],
) -> None:
    drivers = replay["drivers"]
    assert order_at_lap(drivers, 1)[:2] == [("LAW", 0.0), ("NOR", 0.883)]
    # NOR leads by the end; VER's gap is the official margin (5738.106 - 5723.504)
    assert order_at_lap(drivers, 71)[:2] == [("NOR", 0.0), ("VER", 14.602)]
    # a car that hasn't completed the lap isn't placed on it: STR stopped after 30
    assert [c for c, _ in order_at_lap(drivers, 30)][-1] == "STR"
    assert "STR" not in [c for c, _ in order_at_lap(drivers, 31)]


def test_lap_times_add_up_to_the_official_race_time(replay: dict[str, Any]) -> None:
    for code in ("NOR", "VER", "LAW", "HAM"):
        d = _driver(replay, code)
        assert round(sum(d["laptimes"]), 3) == d["raceTime"], code


def test_pit_stops_and_stints(replay: dict[str, Any]) -> None:
    nor = _driver(replay, "NOR")
    assert [s["lap"] for s in nor["stops"]] == [16, 49, 62]
    assert nor["stops"][0]["dur"] == 23.995
    assert nor["stints"] == [
        [1, 16, "I", 0],
        [17, 49, "S", 0],
        [50, 62, "S", 0],
        [63, 71, "I", 0],
    ]
    assert [s["lap"] for s in _driver(replay, "LEC")["stops"]] == [16, 61]
    # a car that didn't start has no laps and no stops, but keeps its grid tyre
    bot = _driver(replay, "BOT")
    assert (bot["laps"], bot["laptimes"], bot["stops"]) == (0, [], [])


def test_a_stint_that_ends_before_it_starts_is_dropped() -> None:
    # OpenF1 lists a tyre set swapped again before it drove a lap with lap_end one
    # below lap_start (the 2026 race at Sepang)
    number = int(_load("jolpica-results")["Results"][0]["number"])
    rows = [
        {
            "driver_number": number,
            "stint_number": n,
            "lap_start": a,
            "lap_end": b,
            "compound": "HARD",
            "tyre_age_at_start": 0,
        }
        for n, a, b in [(1, 1, 2), (2, 3, 2), (3, 3, 9)]
    ]
    stints = build_replay(_brazil(stints=rows))["drivers"][0]["stints"]
    assert stints == [[1, 2, "H", 0], [3, 9, "H", 0]]


def test_the_pit_loss_is_the_median_time_in_the_pit_lane(
    replay: dict[str, Any],
) -> None:
    # Jolpica's 15 stops for these cars, sorted: 23.346 ... 24.145 (STR, the 8th) ...
    # 25.519
    assert replay["pitLoss"] == {"secs": 24.1, "stops": 15}


def test_the_pit_loss_doesnt_need_openf1s_stints() -> None:
    assert build_replay(_brazil(stints=[]))["pitLoss"] == {"secs": 24.1, "stops": 15}


def _stops_car(*durs: float | None) -> dict[str, Any]:
    return {
        "laptimes": [90.0] * 50,
        "stops": [{"lap": 10 * (i + 1), "dur": d} for i, d in enumerate(durs)],
        "stints": [],
    }


def test_a_red_flag_tyre_change_isnt_counted() -> None:
    # Monaco 2026: the cars changed tyres in the pit lane under the red flag (2154 s)
    assert pit_loss([_stops_car(22.0, 2154.149, 24.0)]) == {"secs": 23.0, "stops": 2}


def test_a_stop_with_no_duration_isnt_counted() -> None:
    assert pit_loss([_stops_car(None)]) is None
    assert pit_loss([_stops_car(None, 21.0)]) == {"secs": 21.0, "stops": 1}


def test_no_stop_gives_no_pit_loss() -> None:
    assert pit_loss([_stops_car()]) is None


# ── Lap times ────────────────────────────────────────────────────────────────


def _laps_without(driver_id: str, lap_number: int) -> list[dict[str, Any]]:
    laps = copy.deepcopy(_load("jolpica-laps"))
    for lap in laps[0]["Laps"]:
        if int(lap["number"]) == lap_number:
            lap["Timings"] = [t for t in lap["Timings"] if t["driverId"] != driver_id]
    return laps


def test_a_missing_lap_time_mid_race_stops_the_build() -> None:
    with pytest.raises(ReplayDataError, match="NOR has no lap time for lap 2"):
        build_replay(_brazil(laps=_laps_without("norris", 2)))


def test_fewer_lap_times_than_laps_completed_stops_the_build() -> None:
    message = "NOR completed 71 laps but has times for 70"
    with pytest.raises(ReplayDataError, match=message):
        build_replay(_brazil(laps=_laps_without("norris", 71)))


def test_no_lap_data_at_all_stops_the_build() -> None:
    with pytest.raises(ReplayDataError):
        build_replay(_brazil(laps=[]))


def test_lap_times_beyond_the_credited_laps_are_kept_and_listed() -> None:
    # Silverstone 2026: SAI is credited with 51 laps but timed on 52
    laps = copy.deepcopy(_load("jolpica-laps"))
    last = next(lap for lap in laps[0]["Laps"] if lap["number"] == "71")
    extra = {"driverId": "hamilton", "position": "9", "time": "1:30.000"}
    last["Timings"].append(extra)
    replay = build_replay(_brazil(laps=laps))
    ham = _driver(replay, "HAM")
    assert (ham["laps"], len(ham["laptimes"]), ham["laptimes"][-1]) == (70, 71, 90.0)
    assert replay["checks"]["extraLaps"] == [{"code": "HAM", "laps": 70, "timed": 71}]


def test_a_car_with_an_extra_lap_time_is_placed_on_its_credited_laps() -> None:
    # Silverstone 2026's SAI: timed on one lap more than the result credits him with.
    # He still takes part in the line order, on his credited laps only.
    laps = copy.deepcopy(_load("jolpica-laps"))
    last = next(lap for lap in laps[0]["Laps"] if lap["number"] == "71")
    extra = {"driverId": "hamilton", "position": "9", "time": "1:30.000"}
    last["Timings"].append(extra)
    replay = build_replay(_brazil(laps=laps))
    assert line_order(replay["drivers"]) == ["NOR", "VER", "LEC", "LAW", "HAM", "STR"]


def _stopped_race(*laps: int, hours: int = 0) -> RaceInput:
    """The recorded race with ten minutes more on `laps` for every car, and `hours` that
    only the official times have."""
    inp = _brazil(
        results=copy.deepcopy(_load("jolpica-results")),
        laps=copy.deepcopy(_load("jolpica-laps")),
    )
    for lap in inp.laps[0]["Laps"]:
        if int(lap["number"]) in laps:
            for t in lap["Timings"]:
                minutes, rest = t["time"].split(":")
                t["time"] = f"{int(minutes) + 10}:{rest}"
    more = (len(laps) * 10 + hours * 60) * 60_000
    for r in inp.results["Results"]:
        if r.get("Time"):
            r["Time"]["millis"] = str(int(r["Time"]["millis"]) + more)
    return inp


def test_hours_the_source_drops_from_a_stopped_lap_are_put_back(
    replay: dict[str, Any],
) -> None:
    # Suzuka 2022: two hours under a red flag, and a lap of 2:09:13 stored as 9:13
    before = build_replay(_stopped_race(17))
    built = build_replay(_stopped_race(17, hours=2))
    for d in built["drivers"]:
        was = _driver(before, d["code"])["laptimes"]
        added = {
            n: round(new - old)
            for n, (new, old) in enumerate(zip(d["laptimes"], was, strict=True), 1)
            if new != old
        }
        # One that was out by then waited for nothing
        assert added == ({17: 7200} if len(was) >= 17 else {}), d["code"]
    nor = _driver(built, "NOR")
    assert round(sum(nor["laptimes"]), 3) == nor["raceTime"]
    # The stay in the pits had lost them too; a stop on any other lap didn't
    assert [s["lap"] for s in nor["stops"] if s["dur"] > 7200] == [16]
    # Leclerc's five seconds are still five
    assert built["resultChanges"] == replay["resultChanges"]


@pytest.mark.parametrize("laps", [(), (17, 40)])
def test_hours_no_single_lap_can_have_lost_are_left_alone(laps: tuple) -> None:
    built = build_replay(_stopped_race(*laps, hours=1))
    before = build_replay(_stopped_race(*laps))
    assert _driver(built, "NOR")["laptimes"] == _driver(before, "NOR")["laptimes"]
    problem = "the winner's laps add up to 3600 s less than the official race time"
    assert problem in replay_problems(built)
    assert problem not in replay_problems(before)


def test_hours_are_left_alone_when_the_field_was_in_the_pits_twice() -> None:
    # A lap that lost its hour can look like any other: the field's stops still show it
    inp = _stopped_race(17, hours=1)
    inp.pitstops = copy.deepcopy(_load("jolpica-pitstops"))
    for r in inp.results["Results"]:
        stop = {"driverId": r["Driver"]["driverId"], "lap": "40", "duration": "50.1"}
        inp.pitstops[0]["PitStops"].append(stop)
    before = build_replay(_stopped_race(17))
    assert (
        _driver(build_replay(inp), "NOR")["laptimes"]
        == (_driver(before, "NOR")["laptimes"])
    )


def test_hours_are_left_alone_though_some_cars_were_out_by_the_second_stop() -> None:
    inp = _stopped_race(17, hours=1)
    inp.pitstops = copy.deepcopy(_load("jolpica-pitstops"))
    gone = "stroll"
    running = set()
    for lap in inp.laps[0]["Laps"]:
        if int(lap["number"]) > 30:
            lap["Timings"] = [t for t in lap["Timings"] if t["driverId"] != gone]
        if int(lap["number"]) == 60:
            running = {t["driverId"] for t in lap["Timings"]}
    for r in inp.results["Results"]:
        if r["Driver"]["driverId"] == gone:
            r.pop("Time", None)
            r.update(laps="30", status="Retired")
    for driver in running:
        stop = {"driverId": driver, "lap": "60", "duration": "50.1"}
        inp.pitstops[0]["PitStops"].append(stop)
    built = build_replay(inp)
    assert max(secs for d in built["drivers"] for secs in d["laptimes"]) < 3600


def test_an_hour_only_some_finishers_miss_is_left_alone() -> None:
    inp = _stopped_race(17, hours=1)
    first = inp.results["Results"][0]
    first["Time"]["millis"] = str(int(first["Time"]["millis"]) - 3_600_000)
    before = build_replay(_stopped_race(17))
    assert (
        _driver(build_replay(inp), "NOR")["laptimes"]
        == (_driver(before, "NOR")["laptimes"])
    )


def _written_over(*pairs: tuple[str, str]) -> RaceInput:
    """The recorded race with the source's old slip: each first driver's fastest lap is
    given as the second one's, and that time is written over the first one's own."""
    results = copy.deepcopy(_load("jolpica-results"))
    laps = copy.deepcopy(_load("jolpica-laps"))
    listed = {
        r["Driver"]["driverId"]: r.get("FastestLap")
        for r in _load("jolpica-results")["Results"]
    }
    for did, other in pairs:
        for r in results["Results"]:
            if r["Driver"]["driverId"] == did:
                r["FastestLap"] = listed[other]
        for race in laps:
            for lap in race["Laps"]:
                for t in lap["Timings"]:
                    if (t["driverId"], lap["number"]) == (did, listed[other]["lap"]):
                        t["time"] = listed[other]["Time"]["time"]
    return _brazil(results=results, laps=laps)


@pytest.mark.parametrize(
    "pairs",
    [
        # Leclerc's penalty of five seconds is told apart from what his lap lost
        [("lawson", "norris"), ("leclerc", "norris")],
        # Lawson's lap 48 was an in-lap, more than five seconds slower than this one
        [("lawson", "max_verstappen"), ("leclerc", "norris")],
        # As it was at Austin in 2022: each car has the next one's
        [("lawson", "norris"), ("norris", "max_verstappen"), ("leclerc", "lawson")],
    ],
)
def test_a_lap_time_written_over_with_another_cars_is_put_right(
    replay: dict[str, Any], pairs: list[tuple[str, str]]
) -> None:
    odd = {"mendedLaps", "placesOff", "unevenLaps"}
    assert not odd & set(replay["checks"])
    built = build_replay(_written_over(*pairs))
    assert len(built["checks"]["mendedLaps"]) == len(pairs)
    assert set(built["checks"]) & odd == {"mendedLaps"}
    # To the millisecond: the race time less the other laps
    for d in built["drivers"]:
        assert d["laptimes"] == _driver(replay, d["code"])["laptimes"], d["code"]
    assert built["resultChanges"] == replay["resultChanges"]


def test_one_car_with_anothers_time_could_be_chance_and_is_left_alone() -> None:
    inp = _written_over(("lawson", "norris"))
    built = build_replay(inp)
    assert "mendedLaps" not in built["checks"]
    assert list(built["checks"]["unevenLaps"]) == ["LAW"]


def test_a_lap_put_right_can_have_lost_more_than_five_seconds() -> None:
    # Schumacher lost 6.569 s at Suzuka in 2022, with no penalty: his places say so
    laps = {
        "aaa": [90.0, 80.0, 90.0],  # lap 2 is ccc's: his own was 86.25
        "bbb": [92.0, 82.0, 91.0],  # lap 2 is ddd's: his own was 82.5
        "ccc": [97.0, 80.0, 91.0],
        "ddd": [99.0, 82.0, 91.0],
    }
    official = {"aaa": 266.25, "bbb": 265.5, "ccc": 268.0, "ddd": 272.0}
    order = [
        ["aaa", "bbb", "ccc", "ddd"],
        ["bbb", "aaa", "ccc", "ddd"],
        ["bbb", "aaa", "ccc", "ddd"],
    ]
    drivers = {
        did: {"code": did.upper(), "laps": 3, "raceTime": official[did], "laptimes": t}
        for did, t in laps.items()
    }

    def result(did: str, time: str) -> dict[str, Any]:
        fastest = {"lap": "2", "Time": {"time": time}}
        return {"Driver": {"driverId": did}, "FastestLap": fastest}

    def lap(n: int, row: list[str]) -> dict[str, Any]:
        places = [{"driverId": d, "position": str(i)} for i, d in enumerate(row, 1)]
        return {"number": str(n), "Timings": places}

    inp = RaceInput(
        results={"Results": [result("aaa", "1:20.000"), result("bbb", "1:22.000")]},
        laps=[{"Laps": [lap(n, row) for n, row in enumerate(order, start=1)]}],
        pitstops=[],
    )
    mended, off, uneven = _mend_laps(inp, drivers)
    assert mended == [
        {"code": "AAA", "lap": 2, "secs": 6.25},
        # With a penalty of five seconds this would fit as well, and the file says so
        {"code": "BBB", "lap": 2, "secs": 0.5, "or": [-4.5]},
    ]
    assert (off, uneven) == (0, {})


def test_laps_that_miss_the_race_time_for_another_reason_are_left_alone() -> None:
    # A second lost on a lap nothing points at, and a race time a quarter hour out
    inp = _brazil(
        results=copy.deepcopy(_load("jolpica-results")),
        laps=copy.deepcopy(_load("jolpica-laps")),
    )
    ver = next(r for r in inp.results["Results"] if r["Driver"]["code"] == "VER")
    ver["Time"]["millis"] = str(int(ver["Time"]["millis"]) - 900_100)
    law = next(r for r in inp.results["Results"] if r["Driver"]["code"] == "LAW")
    law["Time"]["millis"] = str(int(law["Time"]["millis"]) + 250)
    stranger = {"driverId": "nobody", "position": "23", "time": "1:20.000"}
    inp.laps[0]["Laps"][0]["Timings"].append(stranger)
    built = build_replay(inp)
    assert built["checks"]["unevenLaps"] == {"VER": -900.1, "LAW": 0.25}
    # No race is shorter than its laps, so there the race time is the one that's out
    was = _driver(build_replay(_brazil()), "VER")["raceTime"]
    assert _driver(built, "VER")["raceTime"] == was
    assert "mendedLaps" not in built["checks"]
    before = build_replay(_brazil())
    for code in ("VER", "LAW"):
        assert _driver(built, code)["laptimes"] == _driver(before, code)["laptimes"]


def test_a_place_the_lap_times_cant_explain_is_counted() -> None:
    laps = copy.deepcopy(_load("jolpica-laps"))
    first, second = laps[0]["Laps"][9]["Timings"][:2]
    first["position"], second["position"] = second["position"], first["position"]
    assert build_replay(_brazil(laps=laps))["checks"]["placesOff"] == 2


# ── The official result ──────────────────────────────────────────────────────


def test_the_final_order_is_the_official_result(replay: dict[str, Any]) -> None:
    codes = [d["code"] for d in replay["drivers"]]
    assert codes == ["NOR", "VER", "LAW", "LEC", "HAM", "STR", "BOT"]
    assert line_order(replay["drivers"]) == ["NOR", "VER", "LEC", "LAW", "HAM", "STR"]


def test_a_stewards_change_after_the_flag_is_recorded(replay: dict[str, Any]) -> None:
    # LEC crossed the line ahead of LAW (3rd of these cars); a 5 s penalty made him 8th
    assert replay["resultChanges"] == [
        {"code": "LEC", "crossed": 3, "official": 8, "addedSecs": 5.0}
    ]


def test_a_car_moved_up_by_someone_elses_penalty_isnt_listed(
    replay: dict[str, Any],
) -> None:
    assert "LAW" not in [c["code"] for c in result_changes(replay["drivers"])]


def test_a_disqualification_ahead_doesnt_hide_a_penalty() -> None:
    # crossed AAA, BBB, CCC; AAA was disqualified and a 5 s penalty put BBB behind CCC
    a = {"code": "AAA", "pos": 3, "laps": 3, "laptimes": [90.0] * 3, "raceTime": None}
    b = {"code": "BBB", "pos": 2, "laps": 3, "laptimes": [91.0] * 3, "raceTime": 278.0}
    c = {"code": "CCC", "pos": 1, "laps": 3, "laptimes": [92.0] * 3, "raceTime": 276.0}
    assert result_changes([a, b, c]) == [
        {"code": "AAA", "crossed": 1, "official": 3, "addedSecs": None},
        {"code": "BBB", "crossed": 2, "official": 2, "addedSecs": 5.0},
    ]


@pytest.mark.parametrize(
    ("status", "text", "laps", "told"),
    [
        # On pole at Monaco in 2021, and never on the grid
        ("Driveshaft", "W", 0, "Did not start"),
        ("Withdrew", "W", 0, "Withdrew"),
        ("Did not start", "W", 0, "Did not start"),
        ("Collision", "R", 0, "Collision"),
        ("+1 Lap", "12", 52, "Lapped"),
        # The source calls some cars that broke down withdrawn too
        ("Withdrew", "W", 30, "Withdrew"),
    ],
)
def test_a_car_that_never_started_is_told_as_one(
    status: str, text: str, laps: int, told: str
) -> None:
    result = {"status": status, "positionText": text, "laps": str(laps)}
    assert _status(result) == told


@pytest.mark.parametrize(
    ("text", "lap", "stay"),
    [
        ("24", 1580.159, 1440.0),  # Ricciardo, waiting out Mugello's red flag in 2020
        ("23:56.402", 1618.0, 1436.402),
        ("22.777", 105.0, 22.777),
        ("24", 105.0, 24.0),
        ("", 90.0, None),
    ],
)
def test_a_wait_of_whole_minutes_isnt_read_as_seconds(
    text: str, lap: float, stay: float | None
) -> None:
    assert _stay(text, lap) == stay


def _finisher(code: str, pos: int, laps: list[float], time: float) -> dict[str, Any]:
    return {
        "code": code,
        "pos": pos,
        "status": "Finished",
        "laps": len(laps),
        "laptimes": laps,
        "raceTime": time,
    }


def test_a_race_time_that_contradicts_the_result_gives_way_to_the_laps() -> None:
    # Alonso in Portugal in 2021: eighth, 1.808 s behind the winner in the source
    cars = [
        _finisher("AAA", 1, [90.0] * 3, 270.0),
        _finisher("BBB", 2, [100.0] * 3, 300.0),
        _finisher("CCC", 3, [111.0] * 3, 270.0),
        _finisher("DDD", 4, [112.0] * 3, 336.0),
    ]
    _mend_race_times(cars)
    assert [c["raceTime"] for c in cars] == [270.0, 300.0, 333.0, 336.0]


def test_a_race_time_that_fits_the_result_stands_whatever_the_laps_say() -> None:
    # BBB's second lap is too long: the fault is the lap's, not the official time's
    cars = [
        _finisher("AAA", 1, [90.0] * 3, 270.0),
        _finisher("BBB", 2, [91.0, 101.0, 91.0], 273.0),
        _finisher("CCC", 3, [92.0] * 3, 276.0),
        # Out of order, but so are its laps: nothing says which is right
        _finisher("DDD", 4, [89.0] * 3, 267.0),
    ]
    _mend_race_times(cars)
    assert [c["raceTime"] for c in cars] == [270.0, 273.0, 276.0, 267.0]


def test_a_penalised_car_off_the_lead_lap_has_no_added_seconds() -> None:
    a = {
        "code": "AAA",
        "pos": 1,
        "laps": 3,
        "laptimes": [90.0, 90.0, 90.0],
        "raceTime": 270.0,
    }
    b = {"code": "BBB", "pos": 3, "laps": 2, "laptimes": [80.0, 80.0], "raceTime": None}
    c = {"code": "CCC", "pos": 2, "laps": 2, "laptimes": [85.0, 85.0], "raceTime": None}
    assert result_changes([a, b, c]) == [
        {"code": "BBB", "crossed": 2, "official": 3, "addedSecs": None}
    ]


# ── The clock ────────────────────────────────────────────────────────────────


def test_lights_out_comes_from_the_cars_timing(replay: dict[str, Any]) -> None:
    # OpenF1 schedules 17:00 (the formation lap); the cars' timing puts lights out 3 min
    # later
    assert replay["lightsOutUtc"] == "2026-11-08T17:03:22.233Z"
    assert replay["checks"]["lightsOutFrom"] == "timing"
    assert replay["checks"]["storedStartOffBy"] == -202
    assert replay["checks"]["storedStartWrong"] is False


def test_lights_out_falls_back_to_the_scheduled_start_without_timing() -> None:
    inp = _brazil(openf1_laps=[])
    _, how = lights_out(inp, {})
    assert how == "scheduled"
    assert build_replay(inp)["lightsOutUtc"] == "2026-11-08T17:00:00.000Z"


def test_timing_far_from_the_schedule_isnt_trusted() -> None:
    laps = copy.deepcopy(_load("openf1-laps"))
    for lap in laps:  # a day out, as a bad timing row would be
        lap["date_start"] = lap["date_start"].replace("2026-11-08", "2026-11-09")
    replay = build_replay(_brazil(openf1_laps=laps))
    assert replay["checks"]["lightsOutFrom"] == "scheduled"


def test_no_session_and_no_timing_gives_no_clock() -> None:
    replay = build_replay(_brazil(session=None, openf1_laps=[]))
    assert replay["lightsOutUtc"] is None
    assert replay["checks"]["lightsOutFrom"] == "none"
    assert replay["rc"] == [] and replay["weather"] == []


def test_a_stored_start_hours_out_is_flagged() -> None:
    # Miami 2026: Jolpica says 20:00 UTC, the race started at 17:00
    results = copy.deepcopy(_load("jolpica-results"))
    results["time"] = "20:00:00Z"
    checks = build_replay(_brazil(results=results))["checks"]
    assert checks["storedStartOffBy"] == 10598
    assert checks["storedStartWrong"] is True


# ── Race control and weather ─────────────────────────────────────────────────


def test_race_control_keeps_what_an_engineer_relays_on_the_race_clock(
    replay: dict[str, Any],
) -> None:
    kinds = [e["kind"] for e in replay["rc"]]
    assert kinds == [
        "lowgrip",
        "overtake_off",
        "green",
        "rainrisk",
        "start",
        "normalgrip",
        "overtake_on",
        "penalty",
        "penalty",
        "lowgrip",
        "overtake_off",
        "chequered",
    ]
    assert replay["rc"][0]["t"] < 0  # before lights out
    start = replay["rc"][4]
    assert abs(start["t"]) < 5  # race control's RACE START sits on lights out
    hul = replay["rc"][8]
    assert (hul["lap"], hul["code"], hul["secs"]) == (53, "HUL", 10)
    assert hul["reason"] == "leaving the track and gaining an advantage"
    flag = replay["rc"][-1]
    # the chequered flag at NOR's race time
    assert (flag["lap"], flag["t"]) == (71, 5723.8)
    assert [e["t"] for e in replay["rc"]] == sorted(e["t"] for e in replay["rc"])


@pytest.mark.parametrize(
    ("row", "kind"),
    [
        ({"category": "Other", "message": "RACE START"}, "start"),
        ({"category": "SafetyCar", "message": "VSC DEPLOYED"}, "vsc"),
        ({"category": "SafetyCar", "message": "VSC ENDING"}, "vsc_end"),
        ({"category": "Other", "message": "RACE WILL RESUME AT 15:39"}, "resume"),
        # how 2026's feed reports a stoppage: no flag, category Other
        ({"category": "Other", "message": "RED FLAG - RACE SUSPENDED"}, "red"),
        (
            {
                "category": "Other",
                "message": "INCIDENT INVOLVING CAR 6 (HAD) NOTED - RED FLAG "
                "INFRINGEMENT",
            },
            None,
        ),
        ({"message": "RACE WILL START BEHIND THE SAFETY CAR"}, "sc"),
        ({"message": "FORMATION LAP WILL BE STARTED BEHIND THE SAFETY CAR"}, None),
        ({"category": "Other", "message": "OVERTAKE ENABLED"}, "overtake_on"),
        ({"category": "Other", "message": "OVERTAKE DISABLED"}, "overtake_off"),
        ({"category": "SafetyCar", "message": "SAFETY CAR DEPLOYED"}, "sc"),
        ({"category": "SafetyCar", "message": "SAFETY CAR IN THIS LAP"}, "sc_end"),
        ({"category": "SafetyCar", "message": "VIRTUAL SAFETY CAR DEPLOYED"}, "vsc"),
        ({"category": "SafetyCar", "message": "VIRTUAL SAFETY CAR ENDING"}, "vsc_end"),
        (
            {
                "category": "Flag",
                "flag": "RED",
                "scope": "Track",
                "message": "RED FLAG",
            },
            "red",
        ),
        (
            {
                "category": "Flag",
                "flag": "YELLOW",
                "scope": "Sector",
                "message": "YELLOW IN TRACK SECTOR 3",
            },
            None,
        ),
        (
            {
                "category": "Other",
                "message": "FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 16 (LEC) "
                "PENALTY SERVED",
            },
            None,
        ),
        (
            {
                "category": "Other",
                "message": "CAR 44 (HAM) TIME 1:29.123 DELETED - TRACK LIMITS AT "
                "TURN 4",
            },
            None,
        ),
    ],
)
def test_classify(row: dict[str, Any], kind: str | None) -> None:
    assert classify(row)[0] == kind


def _said(at: str, lap: int, message: str) -> dict[str, Any]:
    return {
        "date": f"2026-10-04T{at}+00:00",
        "lap_number": lap,
        "category": "SafetyCar" if message.startswith("SAFETY CAR") else "Other",
        "message": message,
    }


_LIGHTS = "2026-10-04T14:20:00+00:00"


@pytest.mark.parametrize(
    ("rows", "events"),
    [
        # Belgium 2025: called five minutes before, no word it came in but the last
        (
            [
                ("14:15:01", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:29:35", 4, "ROLLING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 575.0, 4)],
        ),
        # Malaysia 2026: its lights on is all that's said, and the standing start
        # comes on lap 2
        (
            [
                ("14:15:06", 1, "SAFETY CAR LIGHTS ON"),
                ("14:20:00", 1, "RACE START"),
                ("14:23:37", 2, "STANDING START"),
            ],
            [("start", 0.0, 1), ("sc", 0.0, 1), ("sc_end", 217.0, 2)],
        ),
        # Zandvoort 2026: it led only the formation lap
        (
            [
                ("14:10:02", 1, "SAFETY CAR LIGHTS ON"),
                ("14:16:10", 1, "STANDING START"),
                ("14:48:47", 3, "STANDING START"),
            ],
            [],
        ),
        # The same, its start logged a second after the first lap's own clock
        ([("14:10:02", 1, "SAFETY CAR LIGHTS ON"), ("14:20:01", 1, _AWAY[1])], []),
        # A red flag on lap 1, then a new start: that one isn't the race's own
        (
            [
                ("14:10:02", 1, "SAFETY CAR LIGHTS ON"),
                ("14:21:00", 1, "RED FLAG - RACE SUSPENDED"),
                ("14:50:00", 2, "STANDING START"),
            ],
            [("red", 60.0, 1)],
        ),
        # Called, and then the race got away without it after all
        (
            [
                ("14:15:01", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:19:00", 1, "STANDING START"),
            ],
            [],
        ),
        # Called, then stopped before the race began
        (
            [
                ("14:10:00", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:12:00", 1, "RED FLAG - RACE SUSPENDED"),
            ],
            [("red", -480.0, 1)],
        ),
        # Called, stopped before the race began, and behind it all the same
        (
            [
                ("14:10:00", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:12:00", 1, "RED FLAG - RACE SUSPENDED"),
                ("14:26:00", 3, "ROLLING START"),
            ],
            [("red", -480.0, 1), ("sc", 0.0, 1), ("sc_end", 360.0, 3)],
        ),
        # It led the first lap only
        (
            [
                ("14:15:01", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:20:45", 1, "ROLLING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 45.0, 1)],
        ),
        (
            [
                ("14:15:06", 1, "SAFETY CAR LIGHTS ON"),
                ("14:21:05", 1, "STANDING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 65.0, 1)],
        ),
        # Its coming in announced early on the lap it leads
        (
            [
                ("14:15:01", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:20:20", 1, "SAFETY CAR IN THIS LAP"),
                ("14:22:00", 1, "ROLLING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 20.0, 1)],
        ),
        (
            [
                ("14:15:06", 1, "SAFETY CAR LIGHTS ON"),
                ("14:20:17", 1, "SAFETY CAR IN THIS LAP"),
                ("14:21:45", 1, "ROLLING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 17.0, 1)],
        ),
        # Called, and stopped on lap 2 with the safety car still out
        (
            [
                ("14:15:01", 1, "RACE WILL START BEHIND THE SAFETY CAR"),
                ("14:23:00", 2, "RED FLAG - RACE SUSPENDED"),
            ],
            [("sc", 0.0, 1), ("red", 180.0, 2)],
        ),
        # Its lights on for the formation lap, in before the start: a later standing
        # start has nothing to do with it
        (
            [
                ("14:10:02", 1, "SAFETY CAR LIGHTS ON"),
                ("14:19:00", 1, "SAFETY CAR IN THIS LAP"),
                ("14:48:47", 3, "STANDING START"),
            ],
            [("sc_end", -60.0, 1)],
        ),
        # Its lights on is all that's said, and it comes in before the standing start
        (
            [
                ("14:15:06", 1, "SAFETY CAR LIGHTS ON"),
                ("14:23:00", 2, "SAFETY CAR IN THIS LAP"),
                ("14:23:37", 2, "STANDING START"),
            ],
            [("sc", 0.0, 1), ("sc_end", 180.0, 2)],
        ),
        # Sent out before the start, and the race begun behind it
        (
            [
                ("14:15:06", 1, "SAFETY CAR LIGHTS ON"),
                ("14:19:00", 1, "SAFETY CAR DEPLOYED"),
                ("14:23:37", 2, "ROLLING START"),
            ],
            [("sc", -60.0, 1), ("sc", 0.0, 1), ("sc_end", 217.0, 2)],
        ),
        # Its lights on for the formation lap, then sent out in the race
        (
            [
                ("14:10:02", 1, "SAFETY CAR LIGHTS ON"),
                ("14:35:00", 9, "SAFETY CAR DEPLOYED"),
                ("14:41:00", 12, "SAFETY CAR IN THIS LAP"),
            ],
            [("sc", 900.0, 9), ("sc_end", 1260.0, 12)],
        ),
        # After a red flag the same words end no safety car (São Paulo 2024)
        ([("15:02:36", 33, "ROLLING START")], []),
        ([("14:58:11", 3, "SAFETY CAR LIGHTS ON"), ("15:01:10", 3, _AWAY[1])], []),
    ],
)
def test_a_race_begun_behind_the_safety_car(
    rows: list[tuple[str, int, str]], events: list[tuple[str, float, int]]
) -> None:
    got = _race_control([_said(*r) for r in rows], instant(_LIGHTS))
    assert [(e["kind"], e["t"], e["lap"]) for e in got] == events


def test_a_penalty_without_a_reason_still_counts() -> None:
    kind, extra = classify(
        {"message": "FIA STEWARDS: 10 SECOND TIME PENALTY FOR CAR 1 (VER)"}
    )
    assert (kind, extra) == ("penalty", {"secs": 10, "code": "VER", "reason": ""})


def test_weather_is_on_the_race_clock(replay: dict[str, Any]) -> None:
    assert replay["weather"][0] == [-3170, 43.6, 16.3, 0]
    assert all(len(w) == 4 for w in replay["weather"])


def test_a_zero_track_temperature_is_dropped() -> None:
    weather = copy.deepcopy(_load("openf1-weather"))
    weather[0]["track_temperature"] = 0.0
    assert len(build_replay(_brazil(weather=weather))["weather"]) == len(weather) - 1


@pytest.mark.parametrize("bad", ["nan", "0", "-1:23.456", "inf"])
def test_a_bad_lap_time_stops_the_build(bad: str) -> None:
    laps = copy.deepcopy(_load("jolpica-laps"))
    laps[0]["Laps"][0]["Timings"][0]["time"] = bad
    with pytest.raises(ReplayDataError, match="bad time"):
        build_replay(_brazil(laps=laps))


# ── Which OpenF1 session is the race ─────────────────────────────────────────


def test_the_race_session_is_on_the_race_date_or_the_day_before() -> None:
    same = {"session_key": 1, "date_start": "2026-11-08T17:00:00+00:00"}
    before = {"session_key": 2, "date_start": "2026-11-21T22:00:00+00:00"}
    assert race_session([same], "2026-11-08") == same
    assert race_session([before], "2026-11-22") == before
    assert race_session([same], "2026-11-10") is None


def test_a_sprint_the_day_before_isnt_the_race() -> None:
    sprint = {
        "session_key": 1,
        "session_name": "Sprint",
        "date_start": "2026-05-02T16:00:00+00:00",
    }
    race = {
        "session_key": 2,
        "session_name": "Race",
        "date_start": "2026-05-03T17:00:00+00:00",
    }
    assert race_session([sprint, race], "2026-05-03") == race
    assert race_session([sprint], "2026-05-03") is None


def test_the_race_date_wins_and_a_date_a_day_early_still_matches() -> None:
    before = {"session_key": 1, "date_start": "2026-11-07T22:00:00+00:00"}
    same = {"session_key": 2, "date_start": "2026-11-08T17:00:00+00:00"}
    assert race_session([before, same], "2026-11-08") == same
    # a stored date a day early (as the 2024 Las Vegas row was)
    late = {"session_key": 3, "date_start": "2024-11-24T06:00:00+00:00"}
    assert race_session([late], "2024-11-23") == late
    assert race_session([late], "2024-11-22") is None


def test_a_cancelled_session_isnt_the_race() -> None:
    off = {
        "session_key": 1,
        "date_start": "2026-04-12T15:00:00+00:00",
        "is_cancelled": True,
    }
    assert race_session([off], "2026-04-12") is None


# ── Outlines ─────────────────────────────────────────────────────────────────


def _outline_fixture(circuit_id: str) -> list[dict[str, Any]]:
    if circuit_id == "interlagos":
        return _load("openf1-location-lap")["points"]
    return json.loads((FIXTURES / "outlines" / f"{circuit_id}.json").read_text())[
        "points"
    ]


@pytest.mark.parametrize("circuit_id", ["interlagos", "monaco", "vegas"])
def test_each_fixture_outline_runs_its_circuits_real_way_round(circuit_id: str) -> None:
    track = outline(_outline_fixture(circuit_id))
    real = DIRECTION[circuit_id]
    assert ("clockwise" if screen_area(track) > 0 else "anticlockwise") == real
    assert track_direction(circuit_id, track) == "ok"


@pytest.mark.parametrize("circuit_id", ["interlagos", "monaco", "vegas"])
def test_each_fixture_outlines_start_lies_inside_its_bounds(circuit_id: str) -> None:
    track = outline(_outline_fixture(circuit_id))
    xs, ys = [p[0] for p in track], [p[1] for p in track]
    start = track[0]
    assert min(xs) <= start[0] <= max(xs) and min(ys) <= start[1] <= max(ys)
    assert min(xs) == 0 and min(ys) == 0 and max(max(xs), max(ys)) == 1000
    assert len(track) == 160
    # one whole lap: it ends back near the line it started from (a tenth of the
    # drawing's size; a lap cut short ends far from it)
    assert math.dist(track[-1], track[0]) < 100
    cut = outline(_outline_fixture(circuit_id)[:200])
    assert math.dist(cut[-1], cut[0]) > 100


def test_the_outline_stops_where_the_lap_returns_to_the_line() -> None:
    # a circle sampled 300 times a lap, with the window running a tenth of a lap past
    # the line: the outline covers the lap once, not the tenth twice
    raw = [
        {
            "x": 1000 * math.cos(2 * math.pi * i / 300),
            "y": 1000 * math.sin(2 * math.pi * i / 300),
        }
        for i in range(330)
    ]
    track = outline(raw)
    angles = [math.atan2(y - 500, x - 500) for x, y in track]
    turns = [(b - a + math.pi) % (2 * math.pi) - math.pi for a, b in pairwise(angles)]
    swept = sum(turns)
    assert 1.95 * math.pi < abs(swept) < 2 * math.pi


def test_bahrain_jeddah_and_imola_have_their_directions() -> None:
    # Wikipedia's List of Formula One circuits, read 2026-11-27
    assert DIRECTION["bahrain"] == "clockwise"
    assert DIRECTION["jeddah"] == DIRECTION["imola"] == "anticlockwise"


def test_las_vegas_and_interlagos_run_anticlockwise() -> None:
    assert DIRECTION["vegas"] == DIRECTION["interlagos"] == "anticlockwise"


def test_the_outline_starts_at_the_line_and_flips_y_for_the_screen() -> None:
    # a square driven anticlockwise on the map, from its bottom left corner (OpenF1's y
    # is up)
    raw = [{"x": 1, "y": 1}, {"x": 11, "y": 1}, {"x": 11, "y": 11}, {"x": 1, "y": 11}]
    track = outline(raw)
    assert track[0] == [0.0, 1000.0]  # the first sample, at the bottom of the screen
    assert track[2] == [1000.0, 0.0]
    # flipping y keeps the picture the map's way round: still anticlockwise, not
    # mirrored
    assert screen_area(track) < 0


def test_a_mirrored_outline_is_caught() -> None:
    track = outline(_outline_fixture("interlagos"))
    mirrored = [[1000 - x, y] for x, y in track]
    assert track_direction("interlagos", mirrored) == "mirrored"


def test_a_figure_of_eight_or_an_unknown_circuit_isnt_checked() -> None:
    track = outline(_outline_fixture("monaco"))
    assert track_direction("suzuka", track) == "unchecked"
    assert track_direction("nowhere", track) == "unchecked"
    assert track_direction("monaco", []) == "none"


def _frozen(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A lap as a frozen position feed sends it: each position repeated 12 times."""
    return [p for p in points[::12] for _ in range(12)]


def test_a_frozen_position_feed_is_caught() -> None:
    live = _outline_fixture("interlagos")
    assert not feed_frozen(live)
    assert feed_frozen(_frozen(live))
    assert not feed_frozen([])


def test_a_frozen_outline_lap_stops_the_build() -> None:
    lap = _frozen(_load("openf1-location-lap")["points"])
    with pytest.raises(ReplayDataError, match="position feed froze"):
        build_replay(_brazil(outline_lap=lap))


def test_too_few_samples_give_no_outline() -> None:
    assert outline([{"x": 1, "y": 2}, {"x": 3, "y": 4}]) == []
    assert outline([]) == []


def test_the_file_says_where_its_outline_came_from(replay: dict[str, Any]) -> None:
    assert replay["trackFrom"] == {
        "season": 2026,
        "session": "Race",
        "lap": 52,
        "driverNumber": "1",
    }
    assert replay["checks"]["trackDirection"] == "ok"


# ── The hand-run script ──────────────────────────────────────────────────────


def _script():
    """scripts/build_replays.py, which isn't a package, loaded by path."""
    if "build_replays" in sys.modules:
        return sys.modules["build_replays"]
    path = Path(__file__).resolve().parents[1] / "scripts" / "build_replays.py"
    spec = importlib.util.spec_from_file_location("build_replays", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules["build_replays"] = module
    spec.loader.exec_module(module)
    return module


def _cache(tmp_path: Path) -> Path:
    cache = tmp_path / "cache"
    shutil.copytree(BRAZIL, cache / "20")
    (cache / "20" / "jolpica-results.json").write_text(
        json.dumps([_load("jolpica-results")])
    )
    (cache / "openf1-sessions-race.json").write_text(
        json.dumps([_load("openf1-session")])
    )
    (cache / "outlines").mkdir()
    shutil.copy(FIXTURES / "outlines" / "vegas.json", cache / "outlines" / "vegas.json")
    return cache


def test_the_script_writes_each_race_and_each_circuits_outline(tmp_path: Path) -> None:
    out = tmp_path / "out"
    assert _script().main(_cache(tmp_path), out) == 0
    replay = json.loads((out / "2026" / "20.json").read_text())
    assert replay["resultChanges"][0]["code"] == "LEC"
    assert replay["trackFrom"]["session"] == "Race"
    brazil = json.loads((out / "2026" / "outlines" / "interlagos.json").read_text())
    assert brazil["points"] == replay["track"]
    vegas = json.loads((out / "2026" / "outlines" / "vegas.json").read_text())
    assert track_direction("vegas", vegas["points"]) == "ok"
    assert vegas["from"] == {
        "season": 2026,
        "session": "Race",
        "lap": 50,
        "driverNumber": "3",
    }


def test_the_script_fails_on_a_mirrored_outline(tmp_path: Path) -> None:
    cache = _cache(tmp_path)
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    body["points"] = [{"x": -pt["x"], "y": pt["y"]} for pt in body["points"]]
    p.write_text(json.dumps(body))
    out = tmp_path / "out"
    assert _script().main(cache, out) == 1
    assert not out.exists()  # nothing written, not even the good race


def test_a_rerun_rebuilds_an_outline_already_in_the_output(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    (out / "2026" / "outlines").mkdir(parents=True)
    stale = out / "2026" / "outlines" / "vegas.json"
    stale.write_text('{"circuitId": "vegas", "points": [[0, 0], [1, 1], [2, 0]]}')
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    flipped = [{"x": -pt["x"], "y": pt["y"]} for pt in body["points"]]
    mirrored = dict(body, points=flipped)
    p.write_text(json.dumps(mirrored))
    assert _script().main(cache, out) == 1  # a file already there doesn't hide it
    p.write_text(json.dumps(body))
    assert _script().main(cache, out) == 0
    assert track_direction("vegas", json.loads(stale.read_text())["points"]) == "ok"


def _freeze_brazil_lap(cache: Path) -> dict[str, Any]:
    p = cache / "20" / "openf1-location-lap.json"
    body = json.loads(p.read_text())
    p.write_text(json.dumps(dict(body, points=_frozen(body["points"]))))
    return body


def test_a_round_whose_lap_froze_draws_from_the_cached_lap(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    live = _freeze_brazil_lap(cache)
    other = {
        "season": 2025,
        "session": "Race",
        "lap_number": 40,
        "driver_number": "4",
        "points": live["points"],
    }
    (cache / "outlines" / "interlagos.json").write_text(json.dumps(other))
    assert _script().main(cache, out) == 0
    replay = json.loads((out / "2026" / "20.json").read_text())
    assert replay["trackFrom"] == {
        "season": 2025,
        "session": "Race",
        "lap": 40,
        "driverNumber": "4",
    }
    drawn = json.loads((out / "2026" / "outlines" / "interlagos.json").read_text())
    assert drawn["points"] == replay["track"] == outline(live["points"])


def test_a_round_with_no_lap_of_its_own_draws_from_the_cached_lap(
    tmp_path: Path,
) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    live = json.loads((BRAZIL / "openf1-location-lap.json").read_text())
    (cache / "20" / "openf1-location-lap.json").rename(tmp_path / "moved.json")
    other = {
        "season": 2025,
        "session": "Race",
        "lap_number": 40,
        "points": live["points"],
    }
    (cache / "outlines" / "interlagos.json").write_text(json.dumps(other))
    assert _script().main(cache, out) == 0
    replay = json.loads((out / "2026" / "20.json").read_text())
    assert replay["trackFrom"]["season"] == 2025
    assert replay["track"] == outline(live["points"])


def test_a_round_with_too_few_samples_draws_from_the_cached_lap(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    live = _load("openf1-location-lap")
    short = dict(live, points=live["points"][:150])  # under 200 samples
    (cache / "20" / "openf1-location-lap.json").write_text(json.dumps(short))
    other = {
        "season": 2025,
        "session": "Race",
        "lap_number": 40,
        "points": live["points"],
    }
    (cache / "outlines" / "interlagos.json").write_text(json.dumps(other))
    assert _script().main(cache, out) == 0
    replay = json.loads((out / "2026" / "20.json").read_text())
    assert replay["track"] == outline(live["points"])


def test_a_frozen_lap_with_no_other_lap_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    _freeze_brazil_lap(cache)
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert "no other lap for interlagos" in capsys.readouterr().out


def test_an_unsafe_circuit_id_writes_nothing(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    race = _load("jolpica-results")
    race["Circuit"]["circuitId"] = "../../frontend/package"
    (cache / "20" / "jolpica-results.json").write_text(json.dumps([race]))
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert not (tmp_path / "frontend").exists()


@pytest.mark.parametrize("season", [None, " ", "twenty"])
def test_a_cached_outline_must_say_its_season(
    tmp_path: Path, season: str | None
) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    if season is None:
        del body["season"]
    else:
        body["season"] = season
    p.write_text(json.dumps(body))
    assert _script().main(cache, out) == 1
    assert not out.exists()


def test_part_of_a_lap_writes_nothing(tmp_path: Path) -> None:
    # the first 200 of Las Vegas's samples: distinct, enough of them and the right way
    # round, but they stop part way round, so closing them would cut across the circuit
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    assert not lap_closes(body["points"][:200]) and lap_closes(body["points"])
    p.write_text(json.dumps(dict(body, points=body["points"][:200])))
    assert _script().main(cache, out) == 1
    assert not out.exists()


def test_a_round_with_part_of_a_lap_draws_from_the_cached_lap(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    live = _load("openf1-location-lap")
    part = dict(live, points=live["points"][:200])
    (cache / "20" / "openf1-location-lap.json").write_text(json.dumps(part))
    other = {"season": 2025, "lap_number": 40, "points": live["points"]}
    (cache / "outlines" / "interlagos.json").write_text(json.dumps(other))
    assert _script().main(cache, out) == 0
    replay = json.loads((out / "2026" / "20.json").read_text())
    assert replay["track"] == outline(live["points"])
    assert replay["trackFrom"]["season"] == 2025


def test_a_cached_outline_with_too_few_samples_writes_nothing(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    p.write_text(json.dumps(dict(body, points=body["points"][:150])))
    assert _script().main(cache, out) == 1
    assert not out.exists()


def test_a_lap_without_a_driver_number_says_none() -> None:
    lap = {"season": " 2025 ", "session": " ", "lap_number": 40, "points": [{}]}
    assert _script()._outline_from(lap, None) == {
        "season": 2025,
        "session": "Race",
        "lap": 40,
        "driverNumber": None,
    }


def test_a_number_that_isnt_finite_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "20" / "openf1-weather.json"
    rows = json.loads(p.read_text())
    rows[1]["track_temperature"] = float("nan")
    p.write_text(json.dumps(rows))
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert "20.json: a number that isn't finite" in capsys.readouterr().out


def test_a_race_without_its_jolpica_laps_writes_nothing(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    (cache / "20" / "jolpica-laps.json").rename(tmp_path / "laps-moved.json")
    assert _script().main(cache, out) == 1
    assert not out.exists()


def test_a_round_with_no_outline_at_all_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # no lap of its own and no cached lap for the circuit: the race would have no map
    cache, out = _cache(tmp_path), tmp_path / "out"
    (cache / "20" / "openf1-location-lap.json").rename(tmp_path / "moved.json")
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert "round 20: no outline for interlagos" in capsys.readouterr().out


def test_a_round_timed_from_the_scheduled_start_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    # without OpenF1's lap starts, lights out falls back to the schedule, which would
    # put race control and the weather minutes off the lap clock
    cache, out = _cache(tmp_path), tmp_path / "out"
    (cache / "20" / "openf1-laps.json").write_text("[]")
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert "round 20: lights out from scheduled" in capsys.readouterr().out


def test_a_season_before_openf1_has_lap_times_and_stops_alone(tmp_path: Path) -> None:
    cache, out = tmp_path / "cache", tmp_path / "out"
    (cache / "20").mkdir(parents=True)
    results = _load("jolpica-results") | {"season": "2019"}
    (cache / "20" / "jolpica-results.json").write_text(json.dumps(results))
    for name in ("jolpica-laps", "jolpica-pitstops"):
        shutil.copy(BRAZIL / f"{name}.json", cache / "20" / f"{name}.json")

    assert _script().main(cache, out) == 0
    replay = json.loads((out / "2019" / "20.json").read_text())
    assert (replay["rc"], replay["weather"], replay["track"]) == ([], [], [])
    assert replay["lightsOutUtc"] is None
    assert all(d["stints"] == [] for d in replay["drivers"])
    assert len(replay["drivers"][0]["laptimes"]) == replay["laps"]
    assert replay["drivers"][0]["stops"]
    # The fixture keeps seven of the race's cars, so their places have holes
    assert replay_problems(replay) == [
        "drivers must be in official order, places 1 to N"
    ]
    assert "track in a season OpenF1 doesn't cover" in replay_problems(
        replay | {"track": [[0, 0], [1, 1], [2, 0]]}
    )
    assert "drivers missing" in replay_problems(replay | {"drivers": 7})
    # The same file is refused for a season OpenF1 covers
    problems = replay_problems(replay | {"season": 2026})
    assert "track has 0 points" in problems
    assert "lights out must come from the cars' timing" in problems


def test_a_results_file_holding_one_race_on_its_own_builds(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    race = _load("jolpica-results")
    (cache / "20" / "jolpica-results.json").write_text(json.dumps(race))
    assert _script().main(cache, out) == 0
    assert json.loads((out / "2026" / "20.json").read_text())["round"] == 20


def test_the_script_writes_the_seasons_index_and_compact_files(tmp_path: Path) -> None:
    out = tmp_path / "out"
    assert _script().main(_cache(tmp_path), out) == 0
    text = (out / "2026" / "index.json").read_text()
    assert text == ('{"season":2026,"rounds":[20],"outlines":["interlagos","vegas"]}')
    assert sorted(p.name for p in out.iterdir()) == ["2026"]


def test_a_cache_with_one_new_race_adds_it_to_the_season(tmp_path: Path) -> None:
    out = tmp_path / "out"
    folder = out / "2026" / "outlines"
    folder.mkdir(parents=True)
    (out / "2026" / "03.json").write_text("{}")
    (folder / "suzuka.json").write_text("{}")
    assert _script().main(_cache(tmp_path), out) == 0
    index = json.loads((out / "2026" / "index.json").read_text())
    assert index["rounds"] == [3, 20]
    assert index["outlines"] == ["interlagos", "suzuka", "vegas"]
    assert (out / "2026" / "03.json").read_text() == "{}"


def test_a_cache_with_no_raced_round_writes_nothing(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    (cache / "20" / "jolpica-results.json").write_text("[]")
    assert _script().main(cache, out) == 1
    assert not out.exists()


def test_a_cache_holding_two_seasons_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    shutil.copytree(cache / "20", cache / "21")
    race = _load("jolpica-results")
    race.update(season="2025", round="21")
    (cache / "21" / "jolpica-results.json").write_text(json.dumps([race]))
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert "more than one season" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("message", "kind"),
    [("RED FLAG - SESSION STOPPED", "red"), ("THE VSC DEPLOYED NOW", "vsc")],
)
def test_a_stoppage_the_builder_doesnt_read_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], message: str, kind: str
) -> None:
    # a new wording must stop the build, not silently drop the event
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "20" / "openf1-race_control.json"
    rows = json.loads(p.read_text())
    rows.append(dict(rows[-1], category="Other", flag=None, message=message))
    p.write_text(json.dumps(rows))
    assert _script().main(cache, out) == 1
    assert not out.exists()
    assert f"round 20: race control has a '{kind}'" in capsys.readouterr().out


def test_a_second_stoppage_the_builder_doesnt_read_is_missed_too() -> None:
    read = {"date": "2026-11-08T17:20:00+00:00", "message": "RED FLAG - RACE SUSPENDED"}
    unread = {"date": "2026-11-08T17:50:00+00:00", "message": "RED FLAG - STOPPED"}
    undated = {"message": "RED FLAG - RACE SUSPENDED"}

    assert missed_stoppages([read]) == []
    assert missed_stoppages([read, unread]) == ["red"]
    assert missed_stoppages([read, undated]) == ["red"]


def test_a_start_behind_the_safety_car_in_other_words_is_missed() -> None:
    at = "2026-11-08T17:00:00+00:00"
    known = {"date": at, "message": "RACE WILL START BEHIND THE SAFETY CAR"}
    other = {"date": at, "message": "RACE WILL BE STARTED BEHIND THE SAFETY CAR"}
    lap = {"date": at, "message": "FORMATION LAP WILL BE STARTED BEHIND THE SAFETY CAR"}

    assert missed_stoppages([known, lap]) == []
    assert missed_stoppages([other]) == ["sc"]


@pytest.mark.parametrize("status", ["+1 Lap", "+12 Laps", "Lapped"])
def test_a_lapped_car_has_one_status(status: str) -> None:
    results = copy.deepcopy(_load("jolpica-results"))
    last = results["Results"][-1]
    last["status"], last["positionText"] = status, last["position"]

    cars = build_replay(_brazil(results=results))["drivers"]
    assert cars[-1]["status"] == "Lapped"


def test_lights_out_comes_from_a_later_lap_when_the_feed_came_in_late() -> None:
    # Miami 2025's timing starts at lap 25: any lap gives the same start
    whole = _brazil()
    drivers = {d["code"]: d for d in build_replay(whole)["drivers"]}
    number = {d["number"]: d for d in drivers.values()}
    late = []
    for lap in whole.openf1_laps:
        car = number.get(str(lap["driver_number"]))
        if lap["lap_number"] == 2 and lap["date_start"] and car:
            third = instant(lap["date_start"]) + car["laptimes"][1]
            late.append({**lap, "lap_number": 3, "date_start": iso(third)})
    assert late

    early_at, _ = lights_out(whole, drivers)
    late_at, how = lights_out(_brazil(openf1_laps=late), drivers)
    assert how == "timing"
    assert late_at == pytest.approx(early_at, abs=0.01)


def test_a_stewards_note_naming_a_red_flag_builds(tmp_path: Path) -> None:
    cache, out = _cache(tmp_path), tmp_path / "out"
    p = cache / "20" / "openf1-race_control.json"
    rows = json.loads(p.read_text())
    note = "INCIDENT INVOLVING CAR 6 (HAD) NOTED - RED FLAG INFRINGEMENT"
    rows.append(dict(rows[-1], category="Other", flag=None, message=note))
    p.write_text(json.dumps(rows))
    assert _script().main(cache, out) == 0
