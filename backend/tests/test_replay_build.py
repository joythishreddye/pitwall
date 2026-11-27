"""The replay builder (brief 002, criteria 1 and 2): a recorded race becomes its replay
file, and every outline runs its circuit's real way round on screen."""

import copy
import importlib.util
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import pytest

from app.replay.build import (
    DIRECTION,
    RaceInput,
    build_replay,
    classify,
    lights_out,
    line_order,
    order_at_lap,
    outline,
    pit_loss,
    race_session,
    result_changes,
    screen_area,
    track_direction,
)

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


def test_the_file_has_brief_002s_fields(replay: dict[str, Any]) -> None:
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


def test_the_pit_loss_counts_only_stops_on_the_same_compound(
    replay: dict[str, Any],
) -> None:
    # The stops onto or off intermediates don't count: NOR 49, VER 45, LAW 48, HAM 38,
    # STR 16
    assert replay["pitLoss"] == {"secs": 24.0, "stops": 5}


def test_no_stop_to_count_gives_no_pit_loss() -> None:
    car = {
        "laptimes": [90.0] * 10,
        "stops": [{"lap": 5, "dur": 22.0}],
        "stints": [[1, 5, "M", 0], [6, 10, "H", 0]],
    }
    assert pit_loss([car]) is None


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
        "green",
        "rainrisk",
        "normalgrip",
        "penalty",
        "penalty",
        "lowgrip",
        "chequered",
    ]
    assert replay["rc"][0]["t"] < 0  # before lights out
    hul = replay["rc"][5]
    assert (hul["lap"], hul["code"], hul["secs"]) == (53, "HUL", 10)
    assert hul["reason"] == "leaving the track and gaining an advantage"
    flag = replay["rc"][-1]
    assert (flag["lap"], flag["t"]) == (
        71,
        5723.8,
    )  # the chequered flag at NOR's race time
    assert [e["t"] for e in replay["rc"]] == sorted(e["t"] for e in replay["rc"])


@pytest.mark.parametrize(
    ("row", "kind"),
    [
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


# ── Which OpenF1 session is the race ─────────────────────────────────────────


def test_the_race_session_is_on_the_race_date_or_the_day_before() -> None:
    same = {"session_key": 1, "date_start": "2026-11-08T17:00:00+00:00"}
    before = {"session_key": 2, "date_start": "2026-11-21T22:00:00+00:00"}
    assert race_session([same], "2026-11-08") == same
    assert race_session([before], "2026-11-22") == before
    assert race_session([same], "2026-11-10") is None


def test_a_cancelled_session_isnt_the_race() -> None:
    off = {
        "session_key": 1,
        "date_start": "2026-04-12T15:00:00+00:00",
        "is_cancelled": True,
    }
    assert race_session([off], "2026-04-12") is None


# ── Outlines (criterion 2) ───────────────────────────────────────────────────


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
    assert track_direction("monaco", []) == "unchecked"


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
    replay = json.loads((out / "20.json").read_text())
    assert replay["resultChanges"][0]["code"] == "LEC"
    assert replay["trackFrom"]["session"] == "Race"
    brazil = json.loads((out / "outlines" / "interlagos.json").read_text())
    assert brazil["points"] == replay["track"]
    vegas = json.loads((out / "outlines" / "vegas.json").read_text())
    assert track_direction("vegas", vegas["points"]) == "ok"
    assert vegas["from"]["session"] == "Race"


def test_the_script_fails_on_a_mirrored_outline(tmp_path: Path) -> None:
    cache = _cache(tmp_path)
    p = cache / "outlines" / "vegas.json"
    body = json.loads(p.read_text())
    body["points"] = [{"x": -pt["x"], "y": pt["y"]} for pt in body["points"]]
    p.write_text(json.dumps(body))
    assert _script().main(cache, tmp_path / "out") == 1
