"""The circuit pages (app/ingestion/circuit_records.py): each number counted again
here from the races' own pages and lap facts."""

import re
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
            best = line.rsplit("since 2018. ", 1)[1]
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
