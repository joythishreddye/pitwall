"""A race's lap facts: from its replay file to the stored digest, and to the text the
answer model reads."""

import importlib.util
import itertools
import json
import re
import sys
from pathlib import Path
from typing import Any

import pytest

from app.replay.build import OPENF1_FROM
from app.replay.digest import (
    DATA_DIR,
    RaceLaps,
    Stop,
    _same_set,
    _start_held,
    digest,
    load_race_laps,
)
from app.replay.facts import (
    MAX_CHARS,
    _pair,
    last_lead_line,
    leaders_line,
    movers_line,
    named_drivers,
    pit_stops,
    race_facts,
    stoppages_line,
)

FIXTURES = Path(__file__).parent / "fixtures" / "replay"
SCRIPT = Path(__file__).parents[1] / "scripts" / "write_race_laps.py"
STORED = sorted(DATA_DIR.glob("*/*.json"))
REPLAYS = Path(__file__).parents[2] / "frontend" / "public" / "replays"


def _which(path: Path) -> str:
    return f"{path.parent.name}-{path.stem}"


@pytest.fixture(scope="module")
def brazil_replay() -> dict[str, Any]:
    return json.loads((FIXTURES / "brazil-2026-expected.json").read_text())


@pytest.fixture(scope="module")
def brazil(brazil_replay: dict[str, Any]) -> RaceLaps:
    return digest(brazil_replay)


def _car(code: str, pos: int, laptimes: list[float], **changes: Any) -> dict[str, Any]:
    return {
        "code": code,
        "name": f"{code.title()} Driver",
        "last": code.title(),
        "pos": pos,
        "grid": pos,
        "status": "Finished",
        "laps": len(laptimes),
        "raceTime": sum(laptimes),
        "laptimes": laptimes,
        "stops": [],
        "stints": [],
        **changes,
    }


def _rc(kind: str, lap: int, t: float = 1.0) -> dict[str, Any]:
    return {"kind": kind, "lap": lap, "t": t, "msg": ""}


def _race(
    drivers: list[dict[str, Any]], rc: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    return {
        "season": 2030,
        "round": 3,
        "race": "Made-up Grand Prix",
        "laps": max(len(d["laptimes"]) for d in drivers),
        "drivers": drivers,
        "resultChanges": [],
        "rc": rc or [],
    }


def _red_flag_race() -> dict[str, Any]:
    """Ten laps. The safety car comes out on lap 3 and the red flag on the same lap;
    everyone waits half an hour in the pit lane on lap 4, and lap 5 leads to the
    restart. CCC is a lap down by the end; DDD never gets going again."""
    stop = [{"lap": 3, "dur": 1800.0}]
    return _race(
        [
            _car(
                "AAA",
                1,
                [92.0, 91.0, 120.0, 1900.0, 150.0, 90.0, 90.0, 90.0, 90.0, 90.0],
                stops=stop,
                stints=[[1, 3, "M", 0], [4, 10, "H", 0]],
            ),
            _car(
                "BBB",
                2,
                [90.0, 90.0, 121.0, 1903.0, 150.0, 91.0, 91.0, 91.0, 91.0, 91.0],
                stops=stop,
                stints=[[1, 3, "S", 0], [4, 10, "M", 0]],
            ),
            _car(
                "CCC",
                3,
                [95.0, 95.0, 125.0, 1890.0, 150.0, 110.0, 115.0, 115.0, 115.0],
                status="Lapped",
                raceTime=None,
                stops=stop,
            ),
            _car("DDD", 4, [96.0, 96.0], status="Retired", raceTime=None),
        ],
        [_rc("green", 1, -2600), _rc("sc", 3), _rc("red", 3), _rc("resume", 4)],
    )


def _driver(race: RaceLaps, code: str):
    return next(d for d in race.drivers if d.code == code)


# ── The digest of the recorded race ──────────────────────────────────────────


def test_the_recorded_race_keeps_its_result(
    brazil: RaceLaps, brazil_replay: dict[str, Any]
) -> None:
    assert (brazil.season, brazil.round, brazil.laps) == (2026, 20, 71)
    assert brazil.race == "Brazilian Grand Prix"
    assert [d.finish for d in brazil.drivers] == [
        d["pos"] for d in brazil_replay["drivers"]
    ]
    for d, raw in zip(brazil.drivers, brazil_replay["drivers"], strict=True):
        assert (d.code, d.grid, d.laps) == (raw["code"], raw["grid"], raw["laps"])
        assert len(d.place) == len(d.gap) == len(raw["laptimes"])
    assert brazil.red_flag == []


def test_places_match_the_ones_the_timing_source_gives() -> None:
    # The fixture holds some of the field, so its places are read off the whole race
    brazil = load_race_laps(2026, 20)
    results = json.loads((FIXTURES / "brazil-2026/jolpica-results.json").read_text())
    code = {r["Driver"]["driverId"]: r["Driver"]["code"] for r in results["Results"]}
    place = {d.code: d.place for d in brazil.drivers}
    checked = 0
    for page in json.loads((FIXTURES / "brazil-2026/jolpica-laps.json").read_text()):
        for lap in page["Laps"]:
            for t in lap["Timings"]:
                n = int(lap["number"])
                assert place[code[t["driverId"]]][n - 1] == int(t["position"])
                checked += 1
    assert checked > 300


def test_the_leaders_cover_every_lap_once(brazil: RaceLaps) -> None:
    led = [(lap, r.code) for r in brazil.leaders for lap in range(r.first, r.last + 1)]
    assert [lap for lap, _ in led] == list(range(1, 72))
    for lap, code in led:
        assert _driver(brazil, code).place[lap - 1] == 1
        if lap < 71:
            assert _driver(brazil, code).gap[lap - 1] == 0


def test_the_last_gap_is_the_official_one(
    brazil: RaceLaps, brazil_replay: dict[str, Any]
) -> None:
    # LEC had 5 s added after the flag, so his summed laps would say otherwise
    winner = brazil_replay["drivers"][0]
    raw = next(d for d in brazil_replay["drivers"] if d["code"] == "LEC")
    lec = _driver(brazil, "LEC")
    assert lec.gap[-1] == round(raw["raceTime"] - winner["raceTime"], 3)
    assert (lec.place[-1], lec.finish, lec.added) == (
        3,
        8,
        5.0,
    )  # 3rd of the fixture's cars


def test_a_car_that_never_started_has_no_laps(brazil: RaceLaps) -> None:
    bot = _driver(brazil, "BOT")
    assert (bot.status, bot.laps, bot.place, bot.gap) == ("Did not start", 0, [], [])


# ── A race with a red flag ───────────────────────────────────────────────────


def test_a_red_flag_ends_the_safety_car_and_runs_to_the_restart() -> None:
    race = digest(_red_flag_race())

    assert race.red_flag == [(3, 4)]
    assert race.safety_car == [(3, 3)]
    assert race.virtual_safety_car == []


def test_no_gap_while_the_race_was_stopped_or_when_lapped() -> None:
    race = digest(_red_flag_race())

    assert _driver(race, "AAA").gap == [2.0, 3.0, None, None, None, 0, 0, 0, 0, 0]
    assert _driver(race, "BBB").gap[5:] == [2.0, 3.0, 4.0, 5.0, 6.0]
    # 107 s behind after lap 9, and the leader's lap 10 took 90
    assert _driver(race, "CCC").gap == [
        *(5.0, 10.0, None, None, None),
        *(22.0, 47.0, 72.0, None),
    ]


def test_a_lapped_car_waiting_on_an_earlier_lap_has_no_gap() -> None:
    # The leader is stopped on lap 5, the car a lap behind on its own lap 4
    replay = _race(
        [
            _car("AAA", 1, [90.0, 90.0, 90.0, 90.0, 2000.0, 90.0]),
            _car("BBB", 2, [120.0, 120.0, 120.0, 1900.0, 100.0]),
        ],
        [_rc("red", 5), _rc("resume", 5)],
    )
    assert _driver(digest(replay), "BBB").gap[3] is None


def test_places_and_leaders_run_through_a_red_flag() -> None:
    race = digest(_red_flag_race())

    assert [(r.code, r.first, r.last) for r in race.leaders] == [
        ("BBB", 1, 3),
        ("AAA", 4, 10),
    ]
    assert _driver(race, "DDD").place == [4, 4]


def test_a_race_that_ended_under_a_red_flag() -> None:
    # Stopped on lap 7 for good: the result went back to the lap before
    rc = [_rc("vsc", 5, t=440.0), _rc("red", 7, t=600.0), _rc("chequered", 6, t=900.0)]
    replay = _race([_car("AAA", 1, [90.0] * 6)], rc)
    race = digest(replay)

    assert race.red_flag == [(6, 6)]
    assert race.virtual_safety_car == [(5, 6)]


def test_caution_periods_that_touch_are_one() -> None:
    rc = [
        _rc("sc", 2),
        _rc("sc_end", 4),
        _rc("sc", 4),
        _rc("sc_end", 5),
        _rc("sc", 8),
        _rc("sc_end", 9),
    ]
    race = digest(_race([_car("AAA", 1, [90.0] * 10)], rc))
    assert race.safety_car == [(2, 5), (8, 9)]


def test_stops_say_the_tyres_before_and_after() -> None:
    race = digest(_red_flag_race())
    assert _driver(race, "AAA").stops == [
        Stop(
            lap=3,
            before="M",
            after="H",
            red_flag=True,
            same_tyres=False,
            through=None,
            minutes=None,
        )
    ]
    assert _driver(race, "CCC").stops == [
        Stop(
            lap=3,
            before=None,
            after=None,
            red_flag=True,
            same_tyres=False,
            through=None,
            minutes=None,
        )
    ]


def test_a_stop_without_new_tyres_has_none_after() -> None:
    # e.g. a drive-through penalty: two stops, one tyre change
    car = _car(
        "AAA",
        1,
        [90.0] * 20,
        stops=[{"lap": 5, "dur": 15.0}, {"lap": 12, "dur": 22.0}],
        stints=[[1, 12, "M", 0], [13, 20, "U", 0]],
    )
    assert digest(_race([car])).drivers[0].stops == [
        Stop(
            lap=5,
            before=None,
            after=None,
            red_flag=False,
            same_tyres=False,
            through=None,
            minutes=None,
        ),
        Stop(
            lap=12,
            before="M",
            after=None,
            red_flag=False,
            same_tyres=False,
            through=None,
            minutes=None,
        ),
    ]


# ── The stored files ─────────────────────────────────────────────────────────


def _script():
    spec = importlib.util.spec_from_file_location("write_race_laps", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_the_script_writes_a_file_the_loader_reads(tmp_path: Path) -> None:
    replays = tmp_path / "replays"
    (replays / "2030").mkdir(parents=True)
    (replays / "2030" / "03.json").write_text(json.dumps(_red_flag_race()))
    (replays / "2030" / "index.json").write_text("{}")

    assert _script().main(replays, 2030, tmp_path / "out") == 0
    assert load_race_laps(2030, 3, tmp_path / "out") == digest(_red_flag_race())


def test_the_script_writes_nothing_for_another_season(tmp_path: Path) -> None:
    (tmp_path / "03.json").write_text(json.dumps(_red_flag_race()))

    assert _script().main(tmp_path, 2026, tmp_path / "out") == 1
    assert not (tmp_path / "out").exists()


def test_a_race_with_no_file_has_no_lap_facts(tmp_path: Path) -> None:
    assert load_race_laps(1950, 1) is None
    assert load_race_laps(2026, 1, tmp_path) is None


def test_a_file_that_cant_be_read_gives_none(tmp_path: Path) -> None:
    (tmp_path / "2026").mkdir()
    (tmp_path / "2026" / "1.json").write_text('{"season": 2026')
    assert load_race_laps(2026, 1, tmp_path) is None


@pytest.mark.parametrize("path", STORED, ids=_which)
def test_every_stored_race_reads_and_its_facts_fit(path: Path) -> None:
    race = load_race_laps(int(path.parent.name), int(path.stem))

    assert race is not None
    assert _which(path) == f"{race.season}-{race.round}"
    # The longest: three drivers in words, the last of them the furthest back
    for question in ("", " ".join(d.code for d in race.drivers[-3:])):
        text = race_facts(race, question)
        assert len(text) <= MAX_CHARS
        assert all(d.last in text for d in race.drivers)


def test_every_race_with_a_replay_file_has_its_lap_facts() -> None:
    replays = Path(__file__).parents[2] / "frontend" / "public" / "replays"
    published = {
        f"{season.parent.name}-{n}"
        for season in replays.glob("*/index.json")
        for n in json.loads(season.read_text())["rounds"]
    }

    assert published == {_which(p) for p in STORED}


# ── The facts as text ────────────────────────────────────────────────────────


def _line(text: str, start: str) -> str:
    return next(x for x in text.splitlines() if x.startswith(start))


def test_the_facts_say_who_led_the_stoppages_and_every_drivers_race() -> None:
    lines = race_facts(digest(_red_flag_race())).splitlines()

    # BBB sat out the red flag on lap 3, and AAA led after it
    assert (
        "10 laps. Bbb led laps 1-3. Aaa took the lead from Bbb on lap 4 and led to the "
        "finish." in lines
    )
    assert (
        "Safety car: lap 3. Red flag: race stopped on lap 3, running again after lap 4."
        in lines
    )
    # The first two home in words, the rest in a line each
    assert (
        "Aaa Driver's race: started 1st, finished 1st, 6.0 s ahead of Bbb. Led laps "
        "4-10, to the finish. Tyres changed while the race was stopped on lap 3, which "
        "isn't a pit stop: mediums to hards. No pit stop. On the way: 2nd on lap 1, "
        "2.0 s off the lead." in lines
    )
    assert "- Ccc started 3rd, finished 3rd, 1 lap down; no pit stop" in lines
    assert "- Ddd started 4th, retired after 2 laps; no pit stop" in lines


def test_a_named_drivers_race_is_told_in_words() -> None:
    text = race_facts(load_race_laps(2026, 13), "How did Antonelli win from 19th?")

    told = _line(text, "Andrea Kimi Antonelli's race")
    assert "started 19th, finished 1st, 3.9 s ahead of Russell." in told
    assert (
        "Led laps 18-22, then lost the lead to Russell on lap 23. Led laps 50-53, to "
        "the finish." in told
    )
    assert "Pit stop on lap 28, new mediums: 2nd on lap 27, 6th on lap 29." in told
    assert "5th on lap 10, 4.1 s off the lead;" in told
    assert _line(text, "- Russell").endswith("3.9 s behind the winner; no pit stop")
    assert "George Russell's race" not in text


def test_a_disqualified_car_is_told_where_it_crossed_the_line() -> None:
    # China 2025: the official result credits Leclerc with no laps at all
    text = race_facts(load_race_laps(2025, 2), "What happened to Leclerc?")

    assert (
        "Charles Leclerc's race: started 6th, crossed the line 5th, then was "
        "disqualified." in text
    )


def test_a_lead_lost_for_good_is_said() -> None:
    race = load_race_laps(2026, 13)
    told = _line(race_facts(race, "Why did Russell lose the lead?"), "George Russell")

    assert "Led laps 23-49, then lost the lead to Antonelli on lap 50 for good." in told
    assert last_lead_line(race) == (
        "The lead changed for the last time on lap 50, from Russell to Antonelli."
    )
    assert last_lead_line(load_race_laps(2026, 17)) == (
        "The lead never changed after lap 1."
    )


def test_a_race_with_no_stops_or_race_control_claims_neither() -> None:
    # Lap times alone, as for a race before race control's messages were kept
    a = _car("AAA", 1, [91.0, 90.0, 90.0, 90.0])
    b = _car("BBB", 2, [90.0, 92.0, 92.0, 92.0])
    race = digest(_race([a, b]))
    text = race_facts(race)

    assert race.race_control is False
    assert "Whether there was a safety car or a red flag isn't known." in text
    assert "Aaa took the lead from Bbb on lap 2" in text
    assert "o pit stop" not in text
    assert "o safety car" not in text


def test_a_red_flag_that_ends_the_race_has_no_restart() -> None:
    race = digest(_race([_car("AAA", 1, [90.0] * 4)], [_rc("red", 3)]))

    assert race.red_flag == [(3, 4)]
    assert "Red flag: race stopped on lap 3. " in race_facts(race).replace("\n", " ")


def test_a_long_repair_is_a_pit_stop_and_not_a_red_flag() -> None:
    laps = [90.0] * 9 + [420.0] + [90.0] * 5
    car = _car("AAA", 1, laps, stops=[{"lap": 10, "dur": 330.0}])
    repaired = digest(_race([car], [_rc("green", 1), _rc("red", 2), _rc("resume", 3)]))

    assert [s.red_flag for s in repaired.drivers[0].stops] == [False]
    assert "Pit stop on lap 10" in race_facts(repaired)


def test_a_quick_stop_before_the_red_flags_wait_is_a_pit_stop() -> None:
    # In on lap 5 for tyres, the red flag comes out on the same lap, and the car waits
    # it out on lap 6; then it's out and in again before the restart on lap 7
    stops = [
        {"lap": 5, "dur": 22.0},
        {"lap": 6, "dur": 1300.0},
        {"lap": 7, "dur": 61.0},
    ]
    rc = [_rc("red", 5), _rc("resume", 7)]
    race = digest(_race([_car("AAA", 1, [90.0] * 12, stops=stops)], rc))

    assert [s.red_flag for s in race.drivers[0].stops] == [False, True, True]
    assert "Pit stop on lap 5:" in race_facts(race)


def test_only_a_car_that_took_the_flag_finished() -> None:
    # Norris broke down seven laps from the end in Austria 2024, and is classified 20th
    text = race_facts(load_race_laps(2024, 11), "How was Verstappen's race?")
    assert _line(text, "- Norris").startswith(
        "- Norris started 2nd, was out after 64 laps, classified 20th for the distance "
        "driven"
    )
    # Black-flagged and stopped past half distance: running 1st then isn't a finish
    race = digest(
        _race(
            [
                _car("AAA", 1, [91.0] * 10),
                _car("BBB", 2, [90.0] * 7, status="Disqualified"),
            ]
        )
    )
    assert "Bbb Driver's race: started 2nd, disqualified after 7 laps." in race_facts(
        race
    )


def test_a_pass_through_the_pit_lane_on_the_same_tyres_is_no_pit_stop() -> None:
    # The safety car led the whole field through it on lap 36
    race = load_race_laps(2026, 15)
    told = _line(race_facts(race, "How did Russell win?"), "George Russell's race")

    assert told.count("Pit stop on") == 1
    # Said as it is: a repair or a penalty would look the same in the data
    assert "Went through the pit lane on lap 36, on the same tyres." in told


@pytest.mark.parametrize(
    ("old", "new", "same"),
    [
        ([1, 20, "M", 0], [21, 50, "M", 20], True),
        ([1, 2, "I", 0], [3, 40, "I", 3], True),  # the formation lap counted
        ([1, 20, "M", 0], [21, 50, "M", 0], False),  # a new set
        ([52, 53, "S", 0], [54, 72, "S", 3], False),  # a used set, a lap out
        ([1, 20, "M", 0], [21, 50, "M", 3], False),  # used, but another set
        ([1, 20, "M", 0], [21, 50, "H", 20], False),
        ([1, 1, "S", 0], [2, 30, "S", 0], False),  # changed after one lap
        (None, [2, 30, "S", 0], False),
    ],
)
def test_the_same_set_of_tyres(old: list | None, new: list, same: bool) -> None:
    assert _same_set(old, new) is same


def test_a_long_repair_on_the_same_tyres_is_a_pit_stop() -> None:
    # Alonso sat in the pits for 16 minutes in Australia 2026, with no red flag
    race = load_race_laps(2026, 1)

    told = _line(race_facts(race, "What happened to Alonso?"), "Fernando Alonso's race")
    assert "Pit stop on lap 13, on the same tyres, 16 minutes in the pit lane:" in told
    assert "lap 13 (on the same tyres)" in _line(race_facts(race), "- Alonso")


def test_stops_and_sets_out_of_step_are_matched_by_lap() -> None:
    # Bahrain's race in Malaysia 2026: tyres changed on the grid gave Lindblad one more
    # set than his stops call for, and the tyre feed missed his last stop
    stops = _driver(load_race_laps(2026, 16), "LIN").stops

    assert [(s.lap, s.before, s.after) for s in stops] == [
        (9, "H", "H"),
        (28, "H", "S"),
        (43, None, None),
    ]


def test_a_set_that_lasted_one_lap_is_what_the_car_came_in_on() -> None:
    # In on lap 2 on the intermediates it had fitted a lap before
    stops = _driver(load_race_laps(2026, 16), "BOR").stops
    assert (stops[0].lap, stops[0].before, stops[0].after) == (2, "I", "S")
    assert not stops[0].same_tyres
    # The source counted this race's sets from the lap of the stop: one change, lap 4
    stops = _driver(load_race_laps(2025, 1), "BEA").stops
    assert [(s.lap, s.before, s.after) for s in stops if s.after == "M"] == [
        (4, "I", "M")
    ]


def test_tyres_changed_under_a_red_flag_are_a_change_of_tyres() -> None:
    # Lindblad, Monaco 2026: twice through the pit lane, then new tyres in the stoppage
    race = load_race_laps(2026, 6)
    told = _line(race_facts(race, "How was Lindblad's race?"), "Arvid Lindblad's race")

    assert "mediums to softs. " in told
    assert "No pit stop." in told
    assert "No change of tyres" not in told
    assert _line(race_facts(race), "- Lindblad").endswith("; no pit stop")


def test_a_wait_of_a_few_minutes_on_a_red_flags_laps_is_its_own() -> None:
    car = _car("AAA", 1, [90.0] * 12, stops=[{"lap": 6, "dur": 240.0}])
    race = digest(_race([car], [_rc("red", 5), _rc("resume", 7)]))

    assert [s.red_flag for s in race.drivers[0].stops] == [True]


@pytest.mark.parametrize("path", STORED, ids=_which)
def test_the_stored_facts_are_what_the_replay_file_gives_now(path: Path) -> None:
    season, rnd = path.parent.name, int(path.stem)
    replay = json.loads((REPLAYS / season / f"{rnd:02}.json").read_text())

    assert load_race_laps(int(season), rnd) == digest(replay)


@pytest.mark.parametrize("path", STORED, ids=_which)
def test_a_stop_is_a_red_flags_only_when_the_race_was_stopped(path: Path) -> None:
    race = load_race_laps(int(path.parent.name), int(path.stem))

    for d in race.drivers:
        for s in d.stops:
            near = any(a - 5 <= s.lap <= b for a, b in race.red_flag)
            during = any(a <= s.lap <= b for a, b in race.red_flag)
            # Before or after the car's wait, one on the flag's laps can be a pit stop
            waits = any(x.red_flag for x in d.stops)
            assert near if s.red_flag else waits or not during


def test_two_named_drivers_are_compared() -> None:
    text = race_facts(
        load_race_laps(2026, 23), "Was Hamilton ever in front of Piastri?"
    )

    assert (
        "On lap 1 Piastri was ahead of Hamilton: Piastri 5th, Hamilton 6th. On lap 35 "
        "Hamilton got ahead of Piastri, who had stopped: Hamilton 1st, Piastri 3rd. On "
        "lap 37 Piastri got ahead of Hamilton, who had stopped: Piastri 2nd, Hamilton "
        "7th. Piastri stayed ahead to lap 58. They were closest on lap 1, 0.4 s apart. "
        "In the second half they were closest on lap 36: 1.8 s. On lap 58 they were "
        "14.1 s apart." in text.splitlines()
    )


def test_a_start_held_up_and_led_by_the_safety_car_is_told() -> None:
    race = load_race_laps(2025, 13)

    assert (race.safety_car, race.red_flag, race.start_held) == ([(1, 4)], [], 78)
    assert stoppages_line(race) == (
        "Safety car: laps 1-4. A red flag before the first lap held up the start for "
        "78 minutes."
    )
    stored = [load_race_laps(int(p.parent.name), int(p.stem)) for p in STORED]
    held = [(r.season, r.round) for r in stored if r.start_held is not None]
    assert held == [(2025, 13)]


def test_a_red_flag_on_the_laps_to_the_grid_need_not_hold_up_the_start() -> None:
    red = {"t": -2100.0, "lap": 1, "kind": "red", "msg": "RED FLAG"}
    resume = {"t": -900.0, "lap": 1, "kind": "resume", "msg": "RACE WILL RESUME AT"}

    assert _start_held([red]) is None
    assert _start_held([resume, red]) is None
    assert _start_held([red, resume]) == 35


def test_laps_behind_the_safety_car_before_the_standing_start() -> None:
    assert load_race_laps(2026, 16).safety_car[0] == (1, 2)


@pytest.mark.parametrize(
    ("season", "rnd", "told"),
    [
        # Each came in to stop and crossed the line in the pit lane ahead of the leader
        (2018, 18, "Hamilton was first over the line on lap 11, in the pit lane,"),
        (2022, 10, "Sainz was first over the line on lap 39, in the pit lane,"),
        (2022, 19, "Leclerc was first over the line on lap 18, in the pit lane,"),
        # The others stood on the grid for the start
        (2026, 16, "Piastri was first over the line on lap 2, in the pit lane,"),
    ],
)
def test_a_lead_taken_in_the_pit_lane_isnt_a_pass(
    season: int, rnd: int, told: str
) -> None:
    race = load_race_laps(season, rnd)
    assert f"{told} and led only that lap." in leaders_line(race)
    # And in the driver's own paragraph, which says how the lead was lost
    name, first = told.split(" was first over")
    own = f"First over{first} so led that lap, then lost the lead to "
    assert own in race_facts(race, f"How did {name} lead?")
    # And in the paragraph of the driver who lost it so
    i = next(i for i, run in enumerate(race.leaders) if f"on lap {run.first}," in told)
    before = next(d for d in race.drivers if d.code == race.leaders[i - 1].code)
    lost = f"lost the lead to {name}, first over the line in the pit lane, on lap "
    assert lost in race_facts(race, f"How did {before.last} lose the lead?")


def test_two_drivers_gap_at_the_flag_is_the_results() -> None:
    # +14.718 and +19.056: rounded to a tenth before they're subtracted, 4.4
    text = race_facts(load_race_laps(2026, 13), "Why was Verstappen ahead of Norris?")

    assert "On lap 53 they were 4.3 s apart." in text


def test_each_change_between_two_drivers_is_told_with_both_places() -> None:
    # From "Norris on laps 29-32; Verstappen on laps 33-53" the chat said Verstappen
    # took the lead back, and with one place each that they never swapped
    text = race_facts(load_race_laps(2026, 13), "How did Verstappen pass Norris?")

    assert "Only 1st is the lead." in text
    assert (
        "On lap 1 Verstappen was ahead of Norris: Verstappen 4th, Norris 7th. On lap "
        "29 Norris got ahead of Verstappen, who had stopped: Norris 4th, Verstappen "
        "7th. On lap 33 Verstappen went past Norris: Verstappen 5th, Norris 6th. "
        "Verstappen stayed ahead to lap 53. " in text
    )


@pytest.mark.parametrize(
    ("season", "rnd", "question", "told"),
    [
        # Over the line in the pit lane while the leader was still on the track
        (
            2018,
            18,
            "How did Räikkönen beat Hamilton?",
            "On lap 11 Hamilton was ahead of Räikkönen over the line, in the pit lane:",
        ),
        (
            2026,
            16,
            "How did Verstappen beat Piastri?",
            "On lap 2 Piastri was ahead of Verstappen over the line, in the pit lane:",
        ),
        # Both cars came through the pit lane on that lap, so it cost neither a place
        (
            2026,
            15,
            "How did Verstappen beat Piastri?",
            "On lap 36 Verstappen got ahead of Piastri: Verstappen 2nd,",
        ),
        # Both stopped, but the other's took over a minute (a nose and wrong tyres)
        (
            2019,
            11,
            "How did Verstappen beat Hamilton?",
            "On lap 30 Verstappen got ahead of Hamilton, whose stop took longer: "
            "Verstappen 1st, Hamilton 5th.",
        ),
        # Both stops were long ones
        (
            2026,
            16,
            "Hülkenberg or Stroll?",
            "On lap 3 Hülkenberg got ahead of Stroll: Hülkenberg",
        ),
        # Eight minutes in the garage that no list of stops has, and the other pitted
        (
            2018,
            13,
            "Bottas or Ricciardo?",
            "On lap 2 Bottas was ahead of Ricciardo over the line, in the pit lane:",
        ),
    ],
)
def test_a_change_between_two_drivers_is_a_pass_only_when_the_data_shows_one(
    season: int, rnd: int, question: str, told: str
) -> None:
    assert told in race_facts(load_race_laps(season, rnd), question)


def test_no_car_near_the_pits_or_in_a_stopped_race_is_said_to_pass_or_be_passed() -> (
    None
):
    said = re.compile(r"On lap (\d+) (\S+) went past (\S+):")
    seen = 0
    for path in STORED:
        race = load_race_laps(int(path.parent.name), int(path.stem))
        by = {d.last: d for d in race.drivers}
        first = sorted(race.drivers, key=lambda d: d.finish)[:6]
        for a, b in itertools.combinations(first, 2):
            for lap, *names in said.findall(_pair(race, a, b)):
                seen += 1
                assert not any(x <= int(lap) <= y for x, y in race.red_flag), path
                for d in (by[name] for name in names):
                    assert d.stops_listed, (path, lap, d.last)
                    near = [s for s in d.stops if s.lap in (int(lap) - 1, int(lap))]
                    assert not near, (path, lap, d.last)
    assert seen > 500


@pytest.mark.parametrize(
    ("season", "rnd", "told"),
    [
        # The race was stopped on laps 8 to 10
        (2020, 9, "Hamilton took the lead from Bottas on lap 10"),
        # Verstappen's only wait in the pits was the red flag's
        (2021, 21, "Ocon took the lead from Verstappen on lap 16"),
    ],
)
def test_a_lead_that_changed_while_the_race_was_stopped_isnt_a_pass_or_a_stop(
    season: int, rnd: int, told: str
) -> None:
    assert told in leaders_line(load_race_laps(season, rnd))


def test_two_drivers_who_kept_swapping_are_listed_shortly() -> None:
    race = load_race_laps(2023, 13)
    pairs = itertools.combinations([d.last for d in race.drivers], 2)
    lines = [
        line
        for a, b in pairs
        for line in race_facts(race, f"{a} or {b}?").splitlines()
        if line.startswith("Which of")
    ]

    assert lines
    for line in lines:
        assert line.count(" from lap ") > 7


def test_any_two_drivers_facts_fit_in_a_race_of_many_stops() -> None:
    # Zandvoort 2023, wet at both ends: the longest facts of any race. Some of its
    # 190 pairs run over, with every stop told, still a small part of a question
    race = load_race_laps(2023, 13)
    pairs = itertools.combinations([d.last for d in race.drivers], 2)
    longest = max(len(race_facts(race, f"{a} or {b}?")) for a, b in pairs)

    assert longest <= MAX_CHARS + 350


def test_a_driver_ahead_on_every_lap() -> None:
    text = race_facts(load_race_laps(2026, 17), "Leclerc or Verstappen?")

    assert (
        "Verstappen was ahead of Leclerc on every lap both ran (1st on lap 1, 1st on "
        "lap 62)." in text
    )


@pytest.mark.parametrize(
    ("question", "codes"),
    [
        ("How was Pérez's race?", ["PER"]),
        ("and perez? and HULKENBERG", ["PER", "HUL"]),
        ("VER against NOR", ["VER", "NOR"]),
        ("did the driver ever stop, or not", []),
        ("What was the order at the end?", []),
        ("Russells pace", ["RUS"]),
    ],
)
def test_the_drivers_a_question_names(question: str, codes: list[str]) -> None:
    race = load_race_laps(2026, 13)

    assert [d.code for d in named_drivers(race, question)] == codes


def test_with_nobody_named_the_first_two_and_the_big_climb_are_told() -> None:
    text = race_facts(load_race_laps(2026, 17), "Did anyone come through the field?")

    told = [x.split("'s race")[0] for x in text.splitlines() if "'s race: " in x]
    assert told == ["Max Verstappen", "Charles Leclerc", "Isack Hadjar"]


def test_who_gained_the_most_places() -> None:
    # Pérez came from the pit lane, behind the 19 on the grid
    assert movers_line(load_race_laps(2021, 1)).startswith(
        "Most places gained, grid to finish: Pérez pit lane to 5th"
    )
    assert movers_line(load_race_laps(2026, 17)) == (
        "Most places gained, grid to finish: Hadjar 22nd to 10th, Russell 19th to 9th."
    )
    assert movers_line(load_race_laps(2026, 23)) == (
        "Nobody finished five or more places up on the grid."
    )


def test_the_facts_say_they_hold_no_reasons(brazil: RaceLaps) -> None:
    text = race_facts(brazil)

    assert "They hold no reason" in text
    assert "Give no reason unless the context states it" in text


def test_a_penalty_after_the_flag_and_a_car_that_never_started(
    brazil: RaceLaps,
) -> None:
    text = race_facts(brazil)

    assert (
        "finished 8th, 78.6 s behind the winner (3rd on the road, then 5 s added)"
        in text
    )
    assert "- Bottas started 17th, did not start\n" not in text
    assert "- Bottas did not start\n" in text


def test_a_big_change_shows_even_between_the_usual_laps() -> None:
    # AAA stops on lap 7: 1st to 5th, on laps no regular step shows
    others = [_car(c * 3, i, [90.5] * 30) for i, c in enumerate("BCDE", start=2)]
    first = _car("AAA", 1, [90.0] * 6 + [120.0] + [90.0] * 23)
    told = _line(race_facts(digest(_race([first, *others]))), "Aaa Driver's race")

    assert "Led laps 1-6" in told
    assert "5th on lap 7, " in told


def test_a_race_too_long_for_the_limit_shows_fewer_laps() -> None:
    brazil = load_race_laps(2026, 20)
    question = "Verstappen, Norris and Lawson"
    short = race_facts(brazil, question, max_chars=5400)

    assert len(short) <= 5400 < len(race_facts(brazil, question))
    assert all(d.last in short for d in brazil.drivers)


def test_two_cars_on_the_same_time_stay_in_the_order_they_were():
    """Azerbaijan 2024, lap 10: a dead heat to the thousandth is no pass."""
    laps = digest(
        _race([_car("aaa", 1, [90.2, 90.1, 90.0]), _car("bbb", 2, [90.1, 90.2, 91.0])])
    )
    assert [(x.code, x.first, x.last) for x in laps.leaders] == [
        ("bbb", 1, 2),
        ("aaa", 3, 3),
    ]


def test_lap_times_alone_show_when_the_race_was_stopped() -> None:
    # As for a race before 2023: no race control, and lap 4 took the field half an hour
    replay = _red_flag_race() | {"rc": []}
    race = digest(replay)

    assert (race.race_control, race.red_flag) == (False, [(3, 5)])
    assert _driver(race, "BBB").gap[2:5] == [None, None, None]
    assert [s.red_flag for s in _driver(race, "AAA").stops] == [True]
    text = race_facts(race)
    assert (
        "The race was stopped within laps 3-5, when nearly every car took over ten "
        "minutes for a lap. Whether there was a safety car isn't known." in text
    )


def test_no_stop_on_a_lap_the_whole_field_came_through_the_pit_lane() -> None:
    # Portugal 2021, laps 2 and 3: as slow as the race's stops, and every car
    def visits(*stops: tuple[int, float]) -> list[dict[str, Any]]:
        return [{"lap": lap, "dur": dur} for lap, dur in stops]

    cars = [
        _car("AAA", 1, [90.0] * 8, stops=visits((2, 22.0), (5, 22.4)), stints=[]),
        _car("BBB", 2, [91.0] * 8, stops=visits((2, 21.9)), stints=[]),
        _car("CCC", 3, [92.0] * 8, stops=visits((2, 23.5), (6, 22.6)), stints=[]),
        # Tyres changed on the way through
        _car("DDD", 4, [93.0] * 8, stops=visits((2, 26.8)), stints=[]),
        _car("EEE", 5, [94.0] * 8, stops=visits((2, 22.1)), stints=[]),
    ]
    race = digest(_race(cars))
    told = {d.code: [s.through for s in d.stops] for d in race.drivers}
    assert told == {
        "AAA": ["field", None],
        "BBB": ["field"],
        "CCC": ["field", None],
        "DDD": [None],
        "EEE": ["field"],
    }
    assert [s.lap for s in pit_stops(race.drivers[0])] == [5]
    line = "Went through the pit lane on lap 2, with the whole field."
    assert line in race_facts(race)
    # Four cars aren't a field
    assert digest(_race(cars[:4])).drivers[1].stops[0].through is None


def test_the_field_is_led_through_though_one_car_went_to_its_garage() -> None:
    # Spa 2018: 16 of 17 on lap 1; Ricciardo's visit isn't listed, and his next lap
    # took eight minutes
    through = [{"lap": 1, "dur": 20.0}]
    field = [
        _car(code * 3, i, [149.0 + i, 180.0, 90.0, 90.0], stops=through, stints=[])
        for i, code in enumerate("ABCDEFGHI", start=1)
    ]

    def told(*following: float) -> set[str | None]:
        rest = [
            _car(f"X{i}", 10 + i, [160.0 + i, after, 90.0], stints=[])
            for i, after in enumerate(following)
        ]
        race = digest(_race([*field, *rest]))
        return {s.through for d in race.drivers for s in d.stops}

    assert told(520.0) == {"field"}
    # One that stayed out on the track is another matter
    assert told(181.0) == {None}
    # So are more than one in ten: most likely a stoppage
    assert told(520.0, 520.0) == {None}
    # A repair on the source's list, a minute and a half long, is no different
    # One with no time on the list could be a stop like any other
    for seconds, through in ((95.0, "field"), (None, None)):
        stop = [{"lap": 1, "dur": seconds}]
        last = _car("XXX", 10, [160.0, 255.0, 90.0], stops=stop)
        race = digest(_race([*field, last]))
        assert {s.through for d in race.drivers[:9] for s in d.stops} == {through}


def test_a_long_wait_the_source_lists_no_stop_for_isnt_told_as_no_stop() -> None:
    # Spa 2018: Ricciardo stood in his garage for minutes, and lists no stop
    stop = [{"lap": 2, "dur": 22.0}]
    cars = [
        _car("AAA", 1, [90.0] * 4, stops=stop),
        _car("BBB", 2, [91.0] * 4),
        _car("CCC", 3, [92.0, 440.0, 92.0], status="Retired"),
    ]
    race = digest(_race(cars))
    assert [d.stops_listed for d in race.drivers] == [True, True, False]
    assert "no pit stop" not in _line_on(race_facts(race, "AAA"), "Ccc")
    assert "no pit stop" in _line_on(race_facts(race, "AAA"), "Bbb")
    assert "No pit stop." not in race_facts(race, "CCC")
    # Only what isn't so is stored
    assert "stops_listed" in race.model_dump_json(exclude_defaults=True)
    assert "stops_listed" not in digest(_race(cars[:2])).model_dump_json(
        exclude_defaults=True
    )


def _line_on(facts: str, last: str) -> str:
    return next(x for x in facts.splitlines() if x.startswith(f"- {last}"))


def test_a_car_with_an_estimated_lap_has_places_and_no_gaps_from_it_on() -> None:
    cars = [_car("AAA", 1, [90.0] * 4), _car("BBB", 2, [91.0] * 4)]
    replay = _race(cars) | {
        "checks": {"estimatedLaps": [{"code": "BBB", "lap": 3, "secs": 91.0}]}
    }
    bbb = digest(replay).drivers[1]
    assert bbb.place == [2, 2, 2, 2]
    assert bbb.gap == [1.0, 2.0, None, 4.0]  # the last is the official one


def test_a_lead_taken_as_the_field_came_through_the_pits_was_taken_on_the_road() -> (
    None
):
    through = [{"lap": 2, "dur": 20.0}]
    cars = [
        _car(code * 3, i, [89.0 + i] * 6, stops=through, stints=[])
        for i, code in enumerate("ABCDE", start=1)
    ]
    # AAA, first on lap 1, loses 2.5 seconds on lap 2
    cars[0]["laptimes"][1] += 2.5
    line = leaders_line(digest(_race(cars)))
    assert "Bbb went past Aaa into the lead on lap 2" in line
    assert "pit lane" not in line


def test_the_tyres_a_car_started_on_arent_new_ones_on_lap_1() -> None:
    cars = [
        _car(
            code * 3,
            i,
            [89.0 + i] * 8,
            stops=[{"lap": 1, "dur": 22.0}],
            stints=[[1, 8, "H", 0]],
        )
        for i, code in enumerate("ABCDE", start=1)
    ]
    stops = [s for d in digest(_race(cars)).drivers for s in d.stops]
    assert [s.through for s in stops] == ["field"] * 5


def test_a_lap_the_whole_field_changed_tyres_on_is_one_of_stops() -> None:
    wet = [{"lap": 4, "dur": 22.0}]
    stints = [[1, 4, "M", 1], [5, 8, "W", 0]]
    cars = [
        _car(code * 3, i, [89.0 + i] * 8, stops=wet, stints=stints)
        for i, code in enumerate("ABCDE", start=1)
    ]
    race = digest(_race(cars))
    assert [s.through for d in race.drivers for s in d.stops] == [None] * 5
    assert "Pit stop on lap 4, mediums to wets" in race_facts(race)


def test_a_car_led_through_the_pit_lane_made_no_stop() -> None:
    # Baku 2021: 15 s on lap 47, behind the safety car, where a stop took 20
    def visits(*stops: tuple[int, float]) -> list[dict[str, Any]]:
        return [{"lap": lap, "dur": dur} for lap, dur in stops]

    cars = [
        _car("AAA", 1, [90.0] * 8, stops=visits((2, 20.1), (6, 15.2)), stints=[]),
        _car("BBB", 2, [91.0] * 8, stops=visits((3, 19.8), (6, 15.1)), stints=[]),
        _car("CCC", 3, [92.0] * 8, stops=visits((3, 20.4), (5, 17.6)), stints=[]),
        _car("DDD", 4, [93.0] * 8, stops=visits((4, 20.2)), stints=[]),
    ]
    race = digest(_race(cars))
    assert [s.through for s in race.drivers[0].stops] == [None, "quick"]
    assert [s.through for s in race.drivers[2].stops] == [None, None]
    # Nobody logged the tyres, so nothing is said about them
    assert "Went through the pit lane on lap 6, quicker than a stop takes." in (
        race_facts(race)
    )
    assert "same tyres" not in race_facts(race)
    assert "Pit stop on lap 2:" in race_facts(race)
    assert "Pit stop on lap 6:" not in race_facts(race)


def test_a_stoppage_shows_when_the_line_split_the_winners_wait_in_two() -> None:
    others = [
        _car(code * 3, i, [89.0 + i, 800.0, 90.0, 90.0])
        for i, code in enumerate("BCDEFGHIJ", start=2)
    ]
    race = digest(_race([_car("AAA", 1, [90.0, 400.0, 400.0, 90.0]), *others]))
    assert race.red_flag == [(1, 3)]


@pytest.mark.parametrize("whole", [4, 1])
def test_one_stoppage_is_told_once_when_the_line_split_most_cars_wait(
    whole: int,
) -> None:
    cars = []
    for i, code in enumerate("ABCDEFGHIJ", start=1):
        rest = [1900.0, 120.0, 90.0] if i <= whole else [900.0, 1120.0, 92.0]
        cars.append(_car(code * 3, i, [(89.0 if i <= whole else 95.0) + i, *rest]))
    assert digest(_race(cars)).red_flag == [(1, 3)]


def test_two_stoppages_stay_two_when_one_cars_lap_touches_both() -> None:
    others = [
        _car(code * 3, i, [89.0 + i, 699.0, 800.0, 90.0, 90.0])
        for i, code in enumerate("BCDEFGHIJ", start=2)
    ]
    winner = _car("AAA", 1, [90.0, 710.0, 400.0, 400.0, 90.0])
    assert digest(_race([winner, *others])).red_flag == [(1, 3), (2, 4)]


def test_a_car_in_ten_waiting_through_both_stoppages_leaves_them_two() -> None:
    twice = [90.0, 700.0, 90.0, 700.0, 90.0]
    cars = [_car(c * 3, i, twice) for i, c in enumerate("ABCDEFGHI", start=1)]
    race = digest(_race([*cars, _car("JJJ", 10, [90.0, 1500.0, 90.0])]))
    assert race.red_flag == [(1, 3), (3, 5)]


def test_long_repairs_after_the_winner_is_home_are_no_stoppage() -> None:
    cars = [_car("AAA", 1, [90.0] * 3), _car("BBB", 2, [91.0, 900.0])]
    assert digest(_race([*cars, _car("CCC", 3, [92.0, 950.0])])).red_flag == []


@pytest.mark.parametrize("rc", [[], [_rc("red", 3), _rc("resume", 5)]])
def test_a_quick_stop_right_after_the_restart_is_a_pit_stop(rc: list) -> None:
    stops = [{"lap": 3, "dur": 1800.0}, {"lap": 5, "dur": 22.0}]
    times = [90.0, 90.0, 90.0, 1900.0, 110.0, 90.0, 90.0]
    race = digest(_race([_car("AAA", 1, times, stops=stops)], rc))

    assert race.red_flag == [(3, 5)]
    assert [s.red_flag for s in race.drivers[0].stops] == [True, False]
    assert "Pit stop on lap 5:" in race_facts(race)


@pytest.mark.parametrize("rc", [[], [_rc("red", 3), _rc("resume", 5)]])
def test_a_second_visit_before_the_restart_is_the_stoppages(rc: list) -> None:
    # Half as long again as the race's usual stop, as at Zandvoort in 2023
    times = [90.0, 90.0, 90.0, 1900.0, 130.0, 90.0, 90.0]
    waited = [{"lap": 3, "dur": 1800.0}, {"lap": 4, "dur": 33.0}]
    usual = [
        {"lap": 1, "dur": 20.0},
        {"lap": 3, "dur": 1800.0},
        {"lap": 6, "dur": 21.0},
    ]
    cars = [_car("AAA", 1, times, stops=waited), _car("BBB", 2, times, stops=usual)]
    race = digest(_race(cars, rc))

    assert [s.red_flag for s in race.drivers[0].stops] == [True, True]
    assert [s.red_flag for s in race.drivers[1].stops] == [False, True, False]


def test_a_long_repair_just_before_the_wait_is_a_pit_stop() -> None:
    stops = [{"lap": 4, "dur": 400.0}, {"lap": 7, "dur": 1500.0}]
    race = digest(
        _race(
            [_car("AAA", 1, [90.0] * 12, stops=stops)],
            [_rc("red", 7), _rc("resume", 9)],
        )
    )
    assert [s.red_flag for s in race.drivers[0].stops] == [False, True]
    assert "Pit stop on lap 4, 7 minutes in the pit lane:" in race_facts(race)


def test_a_red_flag_after_the_finish_stopped_nothing() -> None:
    race = digest(
        _race(
            [_car("AAA", 1, [90.0] * 5)],
            [_rc("chequered", 5, t=450.0), _rc("red", 5, t=520.0)],
        )
    )
    assert race.red_flag == []


def test_a_car_that_withdrew_before_the_race_did_not_start() -> None:
    gone = {"status": "Withdrew", "raceTime": None, "grid": 0}
    text = race_facts(
        digest(
            _race(
                [
                    _car("AAA", 1, [90.0] * 5),
                    _car("BBB", 2, [91.0] * 5),
                    _car("CCC", 3, [92.0, 92.0], **gone),
                    _car("DDD", 4, [], **gone),
                ]
            )
        )
    )
    assert "Ddd did not start" in text
    assert "Ccc started from the pit lane, withdrew after 2 laps" in text


def test_half_the_field_a_lap_further_on_is_one_stoppage() -> None:
    cars = [
        _car("AAA", 1, [90.0, 90.0, 90.0, 1900.0, 90.0, 90.0]),
        _car("BBB", 2, [91.0, 90.0, 90.0, 1899.0, 90.0, 90.0]),
        _car("CCC", 3, [135.0, 136.0, 1905.0, 95.0, 90.0]),
        _car("DDD", 4, [136.0, 136.0, 1905.0, 95.0, 90.0]),
    ]
    assert digest(_race(cars)).red_flag == [(3, 5)]


def test_the_longest_stay_is_the_wait_when_a_repair_follows_it() -> None:
    stops = [{"lap": 3, "dur": 1800.0}, {"lap": 4, "dur": 400.0}]
    race = digest(
        _race(
            [_car("AAA", 1, [90.0] * 9, stops=stops)],
            [_rc("red", 3), _rc("resume", 5)],
        )
    )
    assert race.drivers[0].stops[0].red_flag


def test_each_red_flag_has_its_own_wait() -> None:
    # The second is shorter, and a car a lap down waits it out before the flag's own lap
    stops = [{"lap": 5, "dur": 1800.0}, {"lap": 7, "dur": 900.0}]
    rc = [_rc("red", 5), _rc("resume", 6), _rc("red", 8), _rc("resume", 9)]
    race = digest(_race([_car("AAA", 1, [90.0] * 12, stops=stops)], rc))
    assert [s.red_flag for s in race.drivers[0].stops] == [True, True]


def test_a_red_flag_after_the_finish_in_a_file_with_no_chequered_flag() -> None:
    race = digest(_race([_car("AAA", 1, [90.0] * 5)], [_rc("red", 5, t=520.0)]))
    assert race.red_flag == []


def test_a_red_flag_past_the_last_lap_counts_with_no_chequered_flag() -> None:
    race = digest(_race([_car("AAA", 1, [90.0] * 5)], [_rc("red", 6, t=520.0)]))
    assert race.red_flag == [(5, 5)]


def test_a_car_out_before_the_flag_or_in_a_race_that_ended_under_it_never_waited() -> (
    None
):
    repair = [{"lap": 3, "dur": 330.0}]
    cars = [
        _car("AAA", 1, [90.0] * 4 + [1500.0] + [90.0] * 4),
        _car("BBB", 2, [92.0, 90.0, 260.0], stops=repair, status="Retired"),
    ]
    race = digest(_race(cars, [_rc("red", 6, t=1900.0), _rc("resume", 7, t=3000.0)]))
    assert [s.red_flag for s in race.drivers[1].stops] == [False]

    ended = _race([_car("AAA", 1, [90.0] * 5, stops=repair)], [_rc("red", 6, t=520.0)])
    assert [s.red_flag for s in digest(ended).drivers[0].stops] == [False]


def test_two_long_repairs_are_no_stoppage() -> None:
    cars = [
        _car("AAA", 1, [90.0] * 6),
        _car("BBB", 2, [90.0, 90.0, 700.0, 90.0, 90.0, 90.0]),
        _car("CCC", 3, [90.0, 90.0, 800.0, 90.0, 90.0, 90.0]),
    ]
    assert digest(_race(cars)).red_flag == []


def test_a_car_that_stopped_just_before_the_stoppage_doesnt_hide_it() -> None:
    cars = [
        _car("AAA", 1, [90.0, 90.0, 1900.0, 90.0, 90.0, 90.0]),
        _car("BBB", 2, [91.0, 90.0, 1901.0, 90.0, 90.0, 90.0]),
        _car("CCC", 3, [89.0, 89.0, 89.0], status="Retired", raceTime=None),
    ]
    assert digest(_race(cars)).red_flag == [(2, 4)]


@pytest.mark.parametrize(
    "path", [p for p in STORED if int(p.parent.name) >= OPENF1_FROM], ids=_which
)
def test_lap_times_alone_find_each_real_red_flag_and_no_other(path: Path) -> None:
    replay = json.loads(
        (REPLAYS / path.parent.name / f"{int(path.stem):02}.json").read_text()
    )
    real, shown = digest(replay).red_flag, digest(replay | {"rc": []}).red_flag

    assert len(real) == len(shown)
    for (a, b), (first, last) in zip(real, shown, strict=True):
        assert first <= b and a <= last


def test_a_repair_before_the_red_flags_wait_is_a_pit_stop() -> None:
    stops = [{"lap": 2, "dur": 90.0}, {"lap": 3, "dur": 1200.0}]
    race = digest(
        _race(
            [_car("AAA", 1, [90.0] * 9, stops=stops)],
            [_rc("red", 2), _rc("resume", 4)],
        )
    )
    assert [s.red_flag for s in race.drivers[0].stops] == [False, True]
    assert "Pit stop on lap 2, 2 minutes in the pit lane:" in race_facts(race)
