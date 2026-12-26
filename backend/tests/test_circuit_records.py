"""The circuit pages (app/ingestion/circuit_records.py): each number counted again
here from the races' own pages and lap facts."""

import json
import re
from collections import Counter
from functools import cache
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from app.ingestion import generate_knowledge
from app.ingestion.circuit_records import (
    Circuit,
    circuit_page,
    moved,
    read_circuits,
    write_circuit_records,
)
from app.rag.chunker import chunk_markdown
from app.replay.digest import DriverLaps, RaceLaps, load_race_laps

KNOWLEDGE = Path(__file__).resolve().parents[1] / "knowledge"
CIRCUITS = {c.ref: c for c in read_circuits(KNOWLEDGE / "races")}
EVERYWHERE = {ref: moved(c.races) for ref, c in CIRCUITS.items() if len(c.races) >= 3}


def _page(ref: str) -> str:
    return circuit_page(CIRCUITS[ref], EVERYWHERE)


def _race(season: int, drivers: list[tuple[str, int]], **given: object) -> RaceLaps:
    """A race of two laps finished in the order given: (name, grid)."""
    facts = {
        "season": season,
        "round": 1,
        "race": "Test Grand Prix",
        "laps": 50,
        "leaders": [{"code": drivers[0][0][:3].upper(), "first": 1, "last": 2}],
        "race_control": False,
        "safety_car": [],
        "virtual_safety_car": [],
        "red_flag": [],
        "drivers": [
            DriverLaps(
                code=name[:3].upper(),
                name=name,
                last=name,
                grid=grid,
                finish=n,
                status="Finished",
                took_flag=True,
                laps=2,
                added=None,
                place=[n, n],
                gap=[float(n - 1), 2.0 * (n - 1)],
                stops=[],
            )
            for n, (name, grid) in enumerate(drivers, start=1)
        ],
    }
    return RaceLaps.model_validate(facts | given)


def test_every_race_at_a_circuit_with_two_is_counted_once() -> None:
    races = [(r.season, r.round) for c in CIRCUITS.values() for r in c.races]
    held: dict[str, list[tuple[int, int]]] = {}
    for page in (KNOWLEDGE / "races").glob("*.md"):
        season, number, ref = page.stem.split("-", 2)
        held.setdefault(ref, []).append((int(season), int(number[1:])))
    # A circuit's only race has its own page, and a second one crowded it out
    assert {ref for ref, at in held.items() if len(at) > 1} == set(CIRCUITS)
    assert sorted(races) == sorted(r for at in held.values() if len(at) > 1 for r in at)


@pytest.mark.parametrize("ref", sorted(CIRCUITS))
def test_the_winners_are_the_race_pages_own(ref: str) -> None:
    page = _page(ref)
    listed = re.findall(r"^- (\d{4}) (.+?): (.+?), from (.+?)(?:, |$)", page, re.M)
    assert len(listed) == len(CIRCUITS[ref].races)
    for race, (season, event, winner, start) in zip(
        reversed(CIRCUITS[ref].races), listed, strict=True
    ):
        name = f"{race.season}-r{race.round:02d}-{ref}.md"
        text = (KNOWLEDGE / "races" / name).read_text()
        told = re.search(
            r"^- \*\*P1:\*\* (.+?) \(.+?\) — started (?:P(\d+)|(.+?)) ", text, re.M
        )
        assert (int(season), winner) == (race.season, told[1])
        assert event in text
        if told[2]:
            assert start.rstrip("stndrh") == told[2]


@pytest.mark.parametrize("ref", sorted(CIRCUITS))
def test_the_most_wins_are_counted_right(ref: str) -> None:
    races = CIRCUITS[ref].races
    names = [r.drivers[0].name for r in races]
    most = max(names.count(n) for n in names)
    page = _page(ref)
    if most == 1:
        assert "Nobody has won more than one of them." in page
    else:
        for name in names:
            line = (
                page.split("has won the most")[0]
                if "has won the most" in page
                else (page.split("have won the most")[0])
            )
            best = line.rsplit("Grand Prix. ", 1)[1]
            assert (name in best) == (names.count(name) == most)


def test_monaco_moves_least_and_the_page_says_so() -> None:
    assert min(EVERYWHERE, key=EVERYWHERE.get) == "monaco"
    page = _page("monaco")
    assert (
        "That's the least movement of them: cars finish nearer to where they started "
        "than at most circuits." in page
    )
    races = CIRCUITS["monaco"].races
    first = sum(r.drivers[0].grid == 1 for r in races)
    assert f"started first won {first} of the {len(races)} races here" in page


def test_a_page_says_which_years_it_counts() -> None:
    # While a new race waits for its laps the page stays as it was, and stays true
    page = _page("monza")
    assert "Nine Grands Prix were run here from 2018 to 2026, all counted" in page
    assert "of the 9 races here from 2018 to 2026" in page


def test_a_circuit_with_two_races_says_how_far_cars_moved_beside_no_other() -> None:
    races = [_race(2025, [("Bb", 2), ("Aa", 1)]), _race(2026, [("Aa", 1), ("Bb", 2)])]
    page = circuit_page(Circuit("x", "Testring", races), {"monza": 2.6})
    assert (
        "A car that finished did so 0.5 places from its start on average (among the "
        "cars that finished)." in page
    )
    assert "against" not in page


def test_a_circuit_in_the_middle_isnt_called_out() -> None:
    order = sorted(EVERYWHERE, key=EVERYWHERE.get)
    assert "movement of them" not in _page(order[len(order) // 2])


def test_places_moved_leave_out_the_cars_that_stopped() -> None:
    # B and C swapped; D, ahead of them all, never got home
    race = _race(2026, [("Aa", 2), ("Cc", 4), ("Bb", 3)])
    assert moved([race]) == pytest.approx(2 / 3)


def test_safety_cars_nobody_logged_arent_told_as_none() -> None:
    old = _race(2019, [("Aa", 1), ("Bb", 2)])
    logged = _race(2025, [("Aa", 1), ("Bb", 2)], race_control=True)
    seen = _race(2026, [("Bb", 2), ("Aa", 1)], race_control=True, safety_car=[(1, 2)])

    both = circuit_page(Circuit("x", "Testring", [seen, seen]), {})
    assert "The safety car came out in both races since 2026 (2026 twice)." in both
    only_old = circuit_page(Circuit("x", "Testring", [old]), {})
    assert "afety car came" not in only_old
    assert "Earlier safety cars" not in only_old
    page = circuit_page(Circuit("x", "Testring", [old, logged, seen]), {})
    assert "The safety car came out in 1 of the 2 races since 2025 (2026)." in page
    assert "Earlier safety cars aren't in the data." in page


def test_stops_nobody_logged_arent_told_as_none() -> None:
    page = circuit_page(
        Circuit("x", "Testring", [_race(2026, [("Aa", 1), ("Bb", 2)])]), {}
    )
    assert "The winner" not in page.split("## Pit stops")[1].split("\n", 1)[1]


def test_two_wins_in_one_season_say_so() -> None:
    first, second, third = (
        _race(2021, [("Aa", 1), ("Bb", 2)]),
        _race(2021, [("Aa", 1), ("Bb", 2)], round=2),
        _race(2022, [("Aa", 1), ("Bb", 2)]),
    )
    page = circuit_page(Circuit("x", "Testring", [first, second, third]), {})
    assert "Aa has won the most: three times (2021 twice and 2022)." in page


def test_a_win_from_the_pit_lane() -> None:
    races = [_race(2025, [("Bb", 1), ("Aa", 2)]), _race(2026, [("Aa", 0), ("Bb", 1)])]
    page = circuit_page(Circuit("x", "Testring", races), {})
    assert "2026 Test Grand Prix: Aa, from the pit lane, 2.0 s ahead of Bb" in page
    assert "The win from furthest back: from the pit lane, Aa in 2026." in page


def test_wins_from_the_same_place_are_all_named() -> None:
    races = [
        _race(2024, [("Bb", 2), ("Aa", 1)]),
        _race(2025, [("Aa", 1), ("Bb", 2)]),
        _race(2026, [("Cc", 2), ("Aa", 1)]),
    ]
    page = circuit_page(Circuit("x", "Testring", races), {})
    assert "The wins from furthest back: from 2nd, Bb in 2024 and Cc in 2026." in page


@pytest.mark.parametrize("ref", sorted(CIRCUITS))
def test_the_cars_that_dropped_out_counted_from_the_lap_files(ref: str) -> None:
    # A car that never started or was disqualified didn't drop out of the race; one
    # withdrawn after some laps did (Magnussen, Turkey 2020)
    ran = ("Finished", "Lapped", "Did not start", "Disqualified")
    out = [
        sum(
            d["status"] not in ran
            and not d["status"].startswith("+")
            and not (d["status"] == "Withdrew" and not d["laps"])
            for d in race["drivers"]
        )
        # Crashed on the last lap, and still classified: Russell, then Norris
        + ((race["season"], race["round"]) in ((2024, 3), (2025, 10)))
        for race in _full(ref)
    ]
    said = f"{sum(out) / len(out):.1f} cars a race dropped out on average."
    assert said in _page(ref)


@pytest.mark.parametrize("ref", CIRCUITS)
def test_the_cars_that_dropped_out_are_the_race_pages_own(ref: str) -> None:
    out = []
    for race in CIRCUITS[ref].races:
        if race.laps < 10:
            continue
        name = f"{race.season}-r{race.round:02d}-{ref}.md"
        text = (KNOWLEDGE / "races" / name).read_text()
        part = text.partition("### Retirements/DNFs")[2].partition("\n#")[0]
        out.append(len(re.findall(r"^- ", part, re.M)))
    said = f"{sum(out) / len(out):.1f} cars a race dropped out on average."
    assert said in _page(ref)


def test_a_race_called_off_is_in_the_winners_but_not_the_averages() -> None:
    page = _page("spa")
    assert "- 2021 Belgian Grand Prix: Max Verstappen, from 1st" in page
    assert "Averages leave out 2021, when only one lap counted." in page
    long = _race(2020, [("Bb", 2), ("Aa", 1)], laps=50)
    short = _race(2021, [("Bb", 2), ("Cc", 3), ("Aa", 1)], laps=1)
    assert moved([long, short]) == moved([long]) == 1


def test_the_pages_wait_for_the_newest_races_laps(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    (tmp_path / "races").mkdir()
    for page in (KNOWLEDGE / "races").glob("*-monza.md"):
        (tmp_path / "races" / page.name).write_text(page.read_text())
    (tmp_path / "races" / "2099-r14-monza.md").write_text("# Not in yet")

    assert write_circuit_records(tmp_path) == 0
    assert not list((tmp_path / "records").glob("*.md"))
    assert "2099-r14-monza" in caplog.text


def test_the_saved_pages_are_the_ones_the_races_give() -> None:
    saved = {p.stem: p.read_text() for p in (KNOWLEDGE / "records").glob("*.md")}
    assert saved == {ref: _page(ref) for ref in CIRCUITS}


def test_the_refresh_writes_them_after_the_race_pages(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    done: list[str] = []
    for part in (
        "generate_driver_profiles",
        "generate_team_profiles",
        "generate_race_summaries",
        "generate_season_pages",
        "write_circuit_records",
    ):
        monkeypatch.setattr(
            generate_knowledge, part, lambda _, part=part: done.append(part) or 1
        )
    assert generate_knowledge.generate_all(MagicMock())["records"] == 1
    assert done.index("write_circuit_records") > done.index("generate_race_summaries")


def test_the_pages_are_written_and_cut_for_the_search(tmp_path: Path) -> None:
    (tmp_path / "races").mkdir()
    for page in (KNOWLEDGE / "races").glob("*-monza.md"):
        (tmp_path / "races" / page.name).write_text(page.read_text())

    assert write_circuit_records(tmp_path) == 1
    chunks = chunk_markdown(tmp_path / "records" / "monza.md")
    assert {c["metadata"]["category"] for c in chunks} == {"circuit_records"}
    assert {c["metadata"]["circuit_ref"] for c in chunks} == {"monza"}
    assert "season" not in chunks[0]["metadata"]
    # No passage is the title alone: it would match the questions and answer none
    assert load_race_laps(2026, 13).drivers[0].name in chunks[0]["content"]


# ── The numbers again, from the replay files the lap facts were made from ──
# Nothing of the page writer's own counting is used here: only the pages' text, and
# each race's results, lap times, pit lane visits and race control messages.

REPLAYS = KNOWLEDGE.parents[1] / "frontend" / "public" / "replays"
HELD = sorted((KNOWLEDGE / "races").glob("*.md"))

# The winner's visits to the pit lane, but for the wait of a red flag, that weren't a
# stop for tyres in the race, each looked up by hand
NOT_A_STOP = {
    (2018, 13): 1,  # Spa: lap 1, the whole field
    (2020, 1): 1,  # Red Bull Ring: lap 56, the whole field
    (2021, 3): 2,  # Portimao: laps 2 and 3, the whole field
    (2021, 6): 1,  # Baku: lap 47, the whole field
    (2021, 11): 1,  # Hungaroring: lap 3, on the way to the grid after the red flag
    (2021, 19): 2,  # Interlagos: laps 7 and 8, the whole field
    (2022, 15): 1,  # Zandvoort: lap 57, the whole field
    (2023, 9): 1,  # Red Bull Ring: lap 2, the whole field
    (2023, 20): 1,  # Interlagos: lap 1, on the same softs
    (2024, 23): 2,  # Losail: laps 36 and 37, on the same hards
    (2025, 1): 3,  # Albert Park: laps 2 to 4, on the same intermediates
    (2025, 10): 3,  # Montreal: laps 67 to 69, on the same hards
    (2026, 6): 1,  # Monaco: lap 66, on the same softs
    (2026, 15): 1,  # Baku: lap 36, on the same softs
}


@cache
def _replay(season: int, number: int) -> dict:
    """A race's replay file, its cars in finishing order."""
    path = REPLAYS / str(season) / f"{number:02d}.json"
    race = json.loads(path.read_text())
    race["drivers"].sort(key=lambda d: d["pos"])
    return race


@cache
def _held_at(ref: str) -> list[dict]:
    """The races run at a circuit, oldest first."""
    at = [p.stem.split("-", 2) for p in HELD]
    return [_replay(int(y), int(r[1:])) for y, r, where in at if where == ref]


def _full(ref: str) -> list[dict]:
    """Its races but the one called off after a lap (Belgium 2021)."""
    return [r for r in _held_at(ref) if r["laps"] >= 10]


def _seasons(races: list[dict]) -> list[str]:
    return [str(r["season"]) for r in races]


def _won_by(race: dict) -> float | None:
    """The winner's time ahead of the second car in the result, if that one finished on
    the same lap."""
    first, second = race["drivers"][:2]
    if second["status"] != "Finished" or not second["raceTime"]:
        return None
    return round(second["raceTime"] - first["raceTime"], 3)


def _places_moved(races: list[dict]) -> float:
    moves = []
    for race in races:
        flag = sum(race["drivers"][0]["laptimes"])
        # A car that got home crossed the line after the winner did
        home = [
            d["grid"]
            for d in race["drivers"]
            if d["status"] in ("Finished", "Lapped")
            and d["grid"]
            and round(sum(d["laptimes"]), 3) >= round(flag, 3)
        ]
        moves += [abs(sorted(home).index(g) - n) for n, g in enumerate(home)]
    return sum(moves) / len(moves)


def _lead_changes(race: dict) -> int:
    """How often another car was first at the line than a lap before."""
    clock = [0.0] * len(race["drivers"])
    changes, leader = 0, None
    for lap in range(race["laps"]):
        ahead = []
        for n, d in enumerate(race["drivers"]):
            if len(d["laptimes"]) > lap:
                clock[n] = round(clock[n] + d["laptimes"][lap], 3)
                ahead.append((clock[n], n != leader, n))
        now = min(ahead)[2]
        changes += leader is not None and now != leader
        leader = now
    return changes


def _stopped(race: dict) -> int:
    """The winner's stops for tyres while the race ran."""
    ran = [s for s in race["drivers"][0]["stops"] if (s["dur"] or 0) < 300]
    return len(ran) - NOT_A_STOP.get((race["season"], race["round"]), 0)


def _had_safety_car(race: dict) -> bool:
    """Out after the start (or for it, Belgium 2025) and before the finish."""
    end = next((m["t"] for m in race["rc"] if m["kind"] == "chequered"), None)
    return any(
        m["kind"] == "sc" and m["t"] >= 0 and (end is None or m["t"] < end)
        for m in race["rc"]
    )


def _told_years(text: str | None) -> list[str]:
    """ "2020 twice and 2026" is 2020, 2020 and 2026."""
    found = re.findall(r"(\d{4})( twice)?", text or "")
    return [year for year, twice in found for _ in range(2 if twice else 1)]


@pytest.mark.parametrize("ref", sorted(CIRCUITS))
def test_the_margins_and_starts_counted_again(ref: str) -> None:
    page = _page(ref)
    races = _held_at(ref)
    for race in races:
        first, second = race["drivers"][:2]
        start = f"from {first['grid']}" if first["grid"] else "from the pit lane"
        line = next(
            row
            for row in page.splitlines()
            if row.startswith(f"- {race['season']} {race['race']}: {first['name']}, ")
            and start in row
        )
        by = _won_by(race)
        said = re.search(r", (\d+\.\d) s ahead of (.+)$", line)
        if by is None:
            assert said is None
        else:
            assert said and said.groups() == (f"{by:.1f}", second["name"])

    margins = [(by, r) for r in races if (by := _won_by(r)) is not None]
    if len(margins) > 1:
        (least, close), *_, (widest, far) = sorted(margins, key=lambda m: m[0])
        assert (
            f"The closest finish: {close['drivers'][0]['name']} by {least:.1f} s in "
            f"{close['season']}. The biggest win: {far['drivers'][0]['name']} by "
            f"{widest:.1f} s in {far['season']}." in page
        )

    grids = [r["drivers"][0]["grid"] for r in races]
    won = re.search(r"The driver who started first won (.+?) (?:races|race)", page)
    count = {"none": 0, "both": 2}.get(won[1].split()[0])
    if count is None:
        count = int(re.search(r"\d+", won[1])[0])
    assert count == grids.count(1)
    if any(g != 1 for g in grids):
        back = 0 if 0 in grids else max(grids)
        told = page.split("from furthest back: ")[1].split(". ")[0]
        assert told.startswith("from the pit lane" if not back else f"from {back}")
        assert _told_years(told) == _seasons(
            [r for r in races if r["drivers"][0]["grid"] == back]
        )


def test_the_places_moved_counted_again() -> None:
    mine = {ref: _places_moved(_full(ref)) for ref in CIRCUITS}
    compared = {ref: m for ref, m in mine.items() if len(_held_at(ref)) >= 3}
    everywhere = sum(compared.values()) / len(compared)
    order = sorted(compared, key=compared.get)
    for ref in CIRCUITS:
        page = _page(ref)
        assert f"finished did so {mine[ref]:.1f} places from its start" in page
        if ref not in compared:
            assert "against" not in page
            continue
        assert (
            f"against {everywhere:.1f} across the {len(compared)} circuits with three "
            "races or more" in page
        )
        told = re.search(r"That's the (?:(\d+)\w\w )?(least|most) movement", page)
        low, high = order.index(ref) + 1, len(order) - order.index(ref)
        if min(low, high) > 5:
            assert told is None
        else:
            side = "least" if low <= 5 else "most"
            assert told and (int(told[1] or 1), told[2]) == (min(low, high), side)


@pytest.mark.parametrize("ref", sorted(CIRCUITS))
def test_the_stops_and_stoppages_counted_again(ref: str) -> None:
    page = _page(ref)
    races = _held_at(ref)

    # Belgium 2021 was one lap behind the safety car: its stops aren't known
    stops = Counter(_stopped(r) for r in races if r["laps"] >= 10)
    told = re.search(r"The winner (.+?) \(tyre", page)[1]
    words = {"didn't stop": 0, "once": 1, "twice": 2, "three": 3, "four": 4, "five": 5}
    if "both races" in told or "all " in told:
        (number,) = stops
        assert next(n for word, n in words.items() if word in told) == number
    else:
        said = {
            words[word]: int(n)
            for word, n in re.findall(
                r"(didn't stop|once|twice|three|four|five)(?: times)? in (\d+)", told
            )
        }
        assert said == stops
        assert f"of the {sum(stops.values())} races" in told

    logged = [r for r in races if r["rc"]]
    with_car = [r for r in logged if _had_safety_car(r)]
    said = re.search(r"The safety car (came|did not come) out in (.+?)\. ", page)
    assert bool(said) == bool(logged)
    if len(logged) == 1:
        assert (said[1] == "came") == bool(with_car)
        assert said[2] == str(logged[0]["season"])
    elif logged:
        assert f"since {logged[0]['season']}" in said[2]
        assert _told_years(said[2].partition("(")[2]) == _seasons(with_car)
        if 0 < len(with_car) < len(logged):
            assert said[2].startswith(f"{len(with_car)} of the {len(logged)} races")

    # The winner waited out a red flag in the pit lane, over ten minutes for one lap, or
    # the race never got going again
    stopped = [
        r
        for r in races
        if any(t > 600 for t in r["drivers"][0]["laptimes"])
        or len(r["drivers"][0]["laptimes"]) < 10
    ]
    said = re.search(r"A red flag stopped (.+?) \((.+?)\)\. ", page)
    assert _told_years(said[2] if said else None) == _seasons(stopped)
    if said and len(stopped) < len(races):
        assert said[1] == f"{len(stopped)} of the {len(races)} races"

    full = _full(ref)
    changes = sum(_lead_changes(r) for r in full) / len(full)
    assert f"The lead changed {changes:.1f} times a race, pit stops included." in page


# Every race from 2018 to 2022 that a red flag stopped at a circuit with a page: those
# years have no race control messages, so the pages go by the lap times
RED_FLAGS_BY_HAND = {
    "bahrain": {2020},
    "baku": {2021},
    "hungaroring": {2021},
    "imola": {2021},
    "jeddah": {2021},
    "monaco": {2022},
    "monza": {2020},
    "silverstone": {2021, 2022},
    "spa": {2021},
    "suzuka": {2022},
}


@pytest.mark.parametrize("ref", CIRCUITS)
def test_the_red_flags_of_the_years_without_race_control(ref: str) -> None:
    said = re.search(r"A red flag stopped .+? \((.+?)\)\. ", _page(ref))
    years = {int(y) for y in re.findall(r"\d{4}", said[1])} if said else set()
    assert {y for y in years if y < 2023} == RED_FLAGS_BY_HAND.get(ref, set())


def test_a_red_flag_before_the_first_lap_held_up_the_start() -> None:
    # Belgium: called off after a few laps in 2021, and started late in 2025
    page = _page("spa")
    assert (
        "A red flag stopped 1 of the 9 races (2021). "
        "A red flag held up the start in 2025. " in page
    )
    assert sum("held up the start" in _page(ref) for ref in CIRCUITS) == 1
