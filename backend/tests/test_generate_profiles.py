"""The knowledge generator's driver and team pages on a fake database: the title
count before and after the season's last race, which runs for the first time
in production after 2026's finale."""

from pathlib import Path

import pytest

from app.ingestion import generate_knowledge as gk
from tests.fake_supabase import FakeSupabase

SEASON = gk.CURRENT_SEASON
_A, _B = 1, 2  # A leads after round 1; B wins the finale and the title
_TEAM = 10
_DRIVERS = {
    _A: {
        "id": _A,
        "ref": "aalto",
        "forename": "Ari",
        "surname": "Aalto",
        "nationality": "Finnish",
        "code": "AAL",
        "dob": "2000-01-01",
    },
    _B: {
        "id": _B,
        "ref": "berg",
        "forename": "Bo",
        "surname": "Berg",
        "nationality": "Swedish",
        "code": "BER",
        "dob": "2000-02-02",
    },
}
_CONSTRUCTOR = {"id": _TEAM, "ref": "one", "name": "Team One", "nationality": "British"}


def _race(rid: int, season: int, rnd: int) -> dict:
    return {
        "id": rid,
        "season": season,
        "round": rnd,
        "name": f"Round {rnd} Grand Prix",
        "date": f"{season}-03-{rnd * 7:02d}",
        "time": "14:00:00",
        "circuits": {"name": f"Circuit {rnd}", "ref": f"c{rnd}"},
    }


def _result(rid: int, race_id: int, driver: int, position: int, points: float) -> dict:
    return {
        "id": rid,
        "race_id": race_id,
        "driver_id": driver,
        "constructor_id": _TEAM,
        "grid": position,
        "position": position,
        "position_text": str(position),
        "points": points,
        "laps": 50,
        "status": "Finished",
        "time_millis": None,
        "fastest_lap_rank": position,
        "drivers": _DRIVERS[driver],
        "constructors": _CONSTRUCTOR,
    }


def _standing(
    sid: int,
    season: int,
    rnd: int,
    kind: str,
    entity: int,
    position: int,
    points: float,
    wins: int,
) -> dict:
    return {
        "id": sid,
        "season": season,
        "round": rnd,
        "type": kind,
        "entity_id": entity,
        "position": position,
        "points": points,
        "wins": wins,
    }


def _db(finale_run: bool) -> FakeSupabase:
    """Last season, which B won, and this season's two rounds: A wins round 1;
    with ``finale_run``, B wins round 2 and takes the title on countback."""
    results = [
        _result(1, 100, _B, 1, 25),
        _result(2, 100, _A, 2, 18),
        _result(3, 1, _A, 1, 25),
        _result(4, 1, _B, 2, 18),
    ]
    standings = [
        _standing(1, SEASON - 1, 1, "driver", _B, 1, 25, 1),
        _standing(2, SEASON - 1, 1, "driver", _A, 2, 18, 0),
        _standing(3, SEASON, 1, "driver", _A, 1, 25, 1),
        _standing(4, SEASON, 1, "driver", _B, 2, 18, 0),
        _standing(5, SEASON, 1, "constructor", _TEAM, 1, 43, 1),
    ]
    if finale_run:
        results += [_result(5, 2, _B, 1, 25), _result(6, 2, _A, 2, 18)]
        standings += [
            _standing(6, SEASON, 2, "driver", _B, 1, 43, 1),
            _standing(7, SEASON, 2, "driver", _A, 2, 43, 1),
            _standing(8, SEASON, 2, "constructor", _TEAM, 1, 86, 2),
        ]
    return FakeSupabase(
        {
            "races": [
                _race(100, SEASON - 1, 1),
                _race(1, SEASON, 1),
                _race(2, SEASON, 2),
            ],
            "race_results": results,
            "standings": standings,
            "qualifying_results": [],
            "constructors": [_CONSTRUCTOR],
        }
    )


def _titles(doc: str) -> str:
    line = next(x for x in doc.splitlines() if "World Championships since" in x)
    return line.rsplit(" ", 1)[-1]


def _doc(root: Path, folder: str, ref: str) -> str:
    return (root / folder / f"{ref}.md").read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("finale_run", "aalto", "berg"),
    [
        # The season's leader isn't a champion before its last race
        (False, "0", "1"),
        # After it, the last round's leader is, and nobody else gains one
        (True, "0", "2"),
    ],
)
def test_this_seasons_title_counts_only_once_every_race_has_results(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    finale_run: bool,
    aalto: str,
    berg: str,
) -> None:
    monkeypatch.setattr(gk, "KNOWLEDGE_DIR", tmp_path)
    assert gk.generate_driver_profiles(_db(finale_run)) == 2
    assert _titles(_doc(tmp_path, "drivers", "aalto")) == aalto
    assert _titles(_doc(tmp_path, "drivers", "berg")) == berg


def test_a_driver_page_gives_the_season_and_the_last_results(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gk, "KNOWLEDGE_DIR", tmp_path)
    gk.generate_driver_profiles(_db(finale_run=True))
    doc = _doc(tmp_path, "drivers", "berg")
    assert "**Current Team:** Team One" in doc
    assert f"## {SEASON} Season Performance" in doc
    # The standings' points (sprints included), not the results' sum
    assert "- **Points (including sprints):** 43\n" in doc
    assert "- **Wins:** 1\n" in doc
    assert "- **Races Entered:** 2\n" in doc
    # He started the finale first
    assert "- **Pole Positions:** 2\n" in doc


def test_a_team_page_gives_its_position_after_the_last_round(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gk, "KNOWLEDGE_DIR", tmp_path)
    assert gk.generate_team_profiles(_db(finale_run=True)) == 1
    doc = _doc(tmp_path, "teams", "one")
    assert "**Championship Position:** P1" in doc
    assert "Ari Aalto" in doc and "Bo Berg" in doc


def test_a_driver_who_changed_teams_shows_his_latest_one(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Aalto moves to Team Two for round 2 (as Lawson and Tsunoda swapped
    # seats after 2025's second round): his current team is Team Two
    two = {"id": 20, "ref": "two", "name": "Team Two", "nationality": "Italian"}
    db = _db(finale_run=True)
    db.tables["race_results"] = [
        {**r, "constructor_id": 20, "constructors": two}
        if r["race_id"] == 2 and r["driver_id"] == _A
        else r
        for r in db.tables["race_results"]
    ]
    db.tables["constructors"].append(two)
    monkeypatch.setattr(gk, "KNOWLEDGE_DIR", tmp_path)
    gk.generate_driver_profiles(db)
    doc = _doc(tmp_path, "drivers", "aalto")
    assert "**Current Team:** Team Two" in doc
    assert "constructor_ref: two\n" in doc
