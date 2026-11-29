"""Every team's points round by round: the constructor standings, or race sums."""

from unittest.mock import MagicMock

from app.api.routes.standings import get_constructor_progression
from tests.test_standings_every_round import _db

MERCEDES, FERRARI, REDBULL = 7, 8, 9
# two drivers per team; only the team counts here
DRIVERS = {MERCEDES: (1, 2), FERRARI: (3, 4), REDBULL: (5, 6)}


def _result(rid: int, race_id: int, team: int, seat: int, points: float) -> dict:
    return {
        "id": rid,
        "race_id": race_id,
        "driver_id": DRIVERS[team][seat],
        "constructor_id": team,
        "points": points,
    }


# Grand Prix points only. Round 1: MER 25+18, FER 15+12, RBR 10+8.
# Round 2 (a sprint weekend): FER 25+18, RBR 15+12, MER 10+8.
RESULTS = [
    _result(1, 11, MERCEDES, 0, 25),
    _result(2, 11, MERCEDES, 1, 18),
    _result(3, 11, FERRARI, 0, 15),
    _result(4, 11, FERRARI, 1, 12),
    _result(5, 11, REDBULL, 0, 10),
    _result(6, 11, REDBULL, 1, 8),
    _result(7, 12, FERRARI, 0, 25),
    _result(8, 12, FERRARI, 1, 18),
    _result(9, 12, REDBULL, 0, 15),
    _result(10, 12, REDBULL, 1, 12),
    _result(11, 12, MERCEDES, 0, 10),
    _result(12, 12, MERCEDES, 1, 8),
]


def _standing(
    sid: int, rnd: int, team: int, position: int, points: float, wins: int = 0
) -> dict:
    return {
        "id": sid,
        "season": 2026,
        "round": rnd,
        "type": "constructor",
        "entity_id": team,
        "position": position,
        "points": points,
        "wins": wins,
    }


# The standings after each round, sprints included (round 2's sprint: RBR 8+7,
# FER 6+5, MER 4+3 on top of the Grand Prix).
FULL_STANDINGS = [
    _standing(1, 1, MERCEDES, 1, 43, 1),
    _standing(2, 1, FERRARI, 2, 27),
    _standing(3, 1, REDBULL, 3, 18),
    _standing(4, 2, FERRARI, 1, 81, 1),
    _standing(5, 2, MERCEDES, 2, 68, 1),
    _standing(6, 2, REDBULL, 3, 60),
]


def _season(standings: list[dict], results: list[dict] = RESULTS) -> MagicMock:
    return _db(
        {
            "races": [
                {"id": 11, "season": 2026, "round": 1},
                {"id": 12, "season": 2026, "round": 2},
            ],
            "race_results": results,
            "standings": standings,
            "constructors": [
                {"id": MERCEDES, "ref": "mercedes", "name": "Mercedes"},
                {"id": FERRARI, "ref": "ferrari", "name": "Ferrari"},
                {"id": REDBULL, "ref": "red_bull", "name": "Red Bull"},
            ],
        }
    )


def _lines(db: MagicMock) -> list[tuple[str, list[int], list[float]]]:
    return [
        (p.constructor_ref, p.rounds, p.points)
        for p in get_constructor_progression(2026, db)
    ]


def test_every_team_from_the_standings_with_sprints_by_position():
    assert _lines(_season(FULL_STANDINGS)) == [
        ("ferrari", [1, 2], [27.0, 81.0]),
        ("mercedes", [1, 2], [43.0, 68.0]),
        ("red_bull", [1, 2], [18.0, 60.0]),
    ]


def test_both_drivers_count_when_summed_from_results():
    # no constructor standings stored: Grand Prix points by team, both seats
    assert _lines(_season([])) == [
        ("ferrari", [1, 2], [27.0, 70.0]),
        ("mercedes", [1, 2], [43.0, 61.0]),
        ("red_bull", [1, 2], [18.0, 45.0]),
    ]


def test_standings_stored_before_a_grand_prix_fall_back_to_results():
    # round 2's standings stored on its sprint Saturday: one win short
    sprint_saturday = [
        *FULL_STANDINGS[:3],
        _standing(4, 2, MERCEDES, 1, 50, 1),
        _standing(5, 2, FERRARI, 2, 38),
        _standing(6, 2, REDBULL, 3, 33),
    ]
    lines = _lines(_season(sprint_saturday))
    assert lines[0] == ("ferrari", [1, 2], [27.0, 70.0])


def test_a_round_missing_from_the_standings_falls_back_to_results():
    lines = _lines(_season(FULL_STANDINGS[3:]))
    assert [name for name, _, _ in lines] == ["ferrari", "mercedes", "red_bull"]
    assert lines[1] == ("mercedes", [1, 2], [43.0, 61.0])


def test_a_team_missing_from_a_rounds_standings_falls_back_to_results():
    lines = _lines(_season(FULL_STANDINGS[:5]))
    assert lines[2] == ("red_bull", [1, 2], [18.0, 45.0])


def test_driver_standings_never_count_as_a_teams():
    driver_rows = [{**row, "type": "driver"} for row in FULL_STANDINGS]
    assert _lines(_season(driver_rows))[0] == ("ferrari", [1, 2], [27.0, 70.0])


def test_no_races_or_no_results_give_no_lines():
    assert get_constructor_progression(2026, _db({"races": []})) == []
    assert _lines(_season(FULL_STANDINGS, results=[])) == []
