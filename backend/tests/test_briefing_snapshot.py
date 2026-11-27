"""The briefing snapshot's title maths on hand-built rows: standings that lag
behind the results, and races without a start time."""

from dataclasses import replace
from datetime import UTC, date, datetime

import pytest

from app.briefing.clock import View
from app.briefing.snapshot import Rows, assemble
from app.schedule import RoundSchedule, Session

# Five 2026 rounds: three run, a fourth with a date but no start time, a fifth
_RACES = tuple(
    {
        "id": rnd,
        "season": 2026,
        "round": rnd,
        "name": f"Round {rnd} Grand Prix",
        "circuit_id": None,
        "date": f"2026-03-{rnd * 7 - 6:02d}",
        "time": None if rnd == 4 else "14:00:00",
    }
    for rnd in range(1, 6)
)
_A, _B, _C = 1, 2, 3


def _result(race: int, driver: int, position: int, points: float) -> dict:
    return {
        "id": race * 10 + driver,
        "race_id": race,
        "driver_id": driver,
        "constructor_id": 1,
        "position": position,
        "grid": position,
        "points": points,
    }


# A wins round 1, B rounds 2 and 3 for few points (made-up totals): after
# round 3, A and B are level on 25, A with one win and two seconds, B with two
# wins and one second
_RESULTS = (
    _result(1, _A, 1, 25),
    _result(1, _B, 2, 18),
    _result(1, _C, 3, 15),
    _result(2, _B, 1, 5),
    _result(2, _A, 2, 0),
    _result(2, _C, 3, 0),
    _result(3, _B, 1, 2),
    _result(3, _A, 2, 0),
    _result(3, _C, 3, 0),
)


def _standing(kind: str, entity: int, position: int, points: float, wins: int) -> dict:
    return {
        "id": position if kind == "driver" else 100 + position,
        "season": 2026,
        "round": 1,
        "type": kind,
        "entity_id": entity,
        "position": position,
        "points": points,
        "wins": wins,
    }


# Standings stored after round 1 only: rounds 2 and 3 come from the results
ROWS = Rows(
    races=_RACES,
    results=_RESULTS,
    standings=(
        _standing("driver", _A, 1, 25, 1),
        _standing("driver", _B, 2, 18, 0),
        _standing("driver", _C, 3, 15, 0),
        _standing("constructor", 1, 1, 58, 1),
    ),
    drivers={
        _A: {"code": "AAA", "surname": "Aalto", "forename": "Ari", "ref": "aalto"},
        _B: {"code": "BBB", "surname": "Berg", "forename": "Bo", "ref": "berg"},
        _C: {"code": "CCC", "surname": "Cruz", "forename": "Cy", "ref": "cruz"},
    },
    constructors={1: {"name": "Team One", "ref": "one"}},
    # A session times file with no sprint weekend in it
    scheduled_seasons=frozenset({2026}),
)
# A day after round 3's start: the after-race view
NOW = datetime(2026, 3, 16, 14, tzinfo=UTC)


def test_a_tie_on_reconstructed_points_goes_on_countback() -> None:
    moment = assemble(ROWS, NOW)
    assert moment.choice.view is View.AFTER_RACE
    assert moment.snapshot.after_round == 3
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    # Level on 25: B's two wins beat A's one, though A has more second places
    # and was ahead in the stored round-1 order
    assert order == [("BBB", 25, 2), ("AAA", 25, 1), ("CCC", 15, 0)]


def _stored(kind: str, rnd: int, entity: int, pos: int, pts: float, wins: int) -> dict:
    row = _standing(kind, entity, pos, pts, wins)
    kind_id = 50 if kind == "constructor" else 0
    return {**row, "id": rnd * 100 + kind_id + pos, "round": rnd}


def test_a_void_round_doesnt_make_a_whole_rounds_standings_count_twice() -> None:
    # Round 1 is in the calendar with no result; round 2's standings hold
    # round 2 whole (its one win), so nothing from the results is added
    rows = replace(
        ROWS,
        results=(_result(2, _A, 1, 25), _result(2, _B, 2, 18), _result(2, _C, 3, 15)),
        standings=(
            _stored("driver", 2, _A, 1, 25, 1),
            _stored("driver", 2, _B, 2, 18, 0),
            _stored("driver", 2, _C, 3, 15, 0),
            _stored("constructor", 2, 1, 1, 58, 1),
        ),
    )
    moment = assemble(rows, datetime(2026, 3, 9, 14, tzinfo=UTC))
    assert moment.snapshot.after_round == 2
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 25, 1), ("BBB", 18, 0), ("CCC", 15, 0)]


def test_countback_counts_the_stored_wins_when_older_results_are_missing() -> None:
    # Only round 3's results are stored; round 2's standings give A two wins.
    # Round 3 levels A and B on 68: A's two wins beat B's one
    rows = replace(
        ROWS,
        results=(_result(3, _B, 1, 25), _result(3, _A, 2, 18), _result(3, _C, 3, 15)),
        standings=(
            _stored("driver", 2, _A, 1, 50, 2),
            _stored("driver", 2, _B, 2, 43, 0),
            _stored("driver", 2, _C, 3, 10, 0),
            _stored("constructor", 2, 1, 1, 103, 2),
        ),
    )
    moment = assemble(rows, NOW)
    assert moment.snapshot.after_round == 3
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 68, 2), ("BBB", 68, 1), ("CCC", 25, 0)]


def _cancelled_after_sprint(*later: dict) -> Rows:
    """Round 2 a sprint weekend whose Grand Prix was cancelled: its sprint is
    in the standings stored after it, and it has no results (nor a win)."""
    sprint = RoundSchedule(2026, 2, "Round 2 Grand Prix", "two", True, ())
    standings = (
        *ROWS.standings,
        _stored("driver", 2, _A, 1, 33, 1),
        _stored("driver", 2, _B, 2, 25, 0),
        _stored("driver", 2, _C, 3, 21, 0),
        _stored("constructor", 2, 1, 1, 79, 1),
        _stored("driver", 3, _A, 1, 33, 1),
        _stored("driver", 3, _B, 2, 27, 1),
        _stored("driver", 3, _C, 3, 21, 0),
        _stored("constructor", 3, 1, 1, 81, 2),
        *later,
    )
    return replace(
        ROWS,
        results=tuple(x for x in _RESULTS if x["race_id"] != 2),
        standings=standings,
        schedules={(2026, 2): sprint},
    )


def test_a_grand_prix_cancelled_after_its_sprint_doesnt_count_a_round_twice() -> None:
    # Round 3's standings hold 2 wins for 3 rounds: they include round 3 whole
    moment = assemble(_cancelled_after_sprint(), NOW)
    assert moment.snapshot.after_round == 3
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 33, 1), ("BBB", 27, 1), ("CCC", 21, 0)]


def test_standings_after_a_grand_prix_without_results_arent_taken_for_a_sprint() -> (
    None
):
    # Round 4's standings were stored after its Grand Prix, before its
    # results: 3 wins, as many as the rounds so far, but only 2 rounds ran a
    # Grand Prix. They hold round 4's Grand Prix, so they're not used
    rows = _cancelled_after_sprint(
        _stored("driver", 4, _A, 1, 58, 2),
        _stored("driver", 4, _B, 2, 45, 1),
        _stored("driver", 4, _C, 3, 36, 0),
        _stored("constructor", 4, 1, 1, 139, 3),
    )
    moment = assemble(rows, NOW)
    assert moment.snapshot.after_round == 3
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 33, 1), ("BBB", 27, 1), ("CCC", 21, 0)]
    round_4 = next(r for r in moment.snapshot.remaining if r.round == 4)
    assert round_4.sprint_run is False


def test_a_race_without_a_start_time_still_counts_as_left_to_run() -> None:
    moment = assemble(ROWS, NOW)
    assert [r.round for r in moment.snapshot.remaining] == [4, 5]
    untimed = moment.snapshot.remaining[0]
    # Its day stands in at midday UTC, so the date reads right
    assert untimed.start == datetime(2026, 3, 22, 12, tzinfo=UTC)
    # It's never a view's race: the next race is round 5
    assert moment.snapshot.next_race is not None
    assert moment.snapshot.next_race.round == 5


def test_standings_that_stop_before_a_sprint_weekend_refuse_rather_than_guess() -> None:
    # The results hold Grands Prix only, so round 2's sprint points would be missing
    sprint = RoundSchedule(2026, 2, "Round 2 Grand Prix", "two", True, ())
    rows = replace(ROWS, schedules={(2026, 2): sprint})
    with pytest.raises(ValueError, match="before round 2's sprint"):
        assemble(rows, NOW)


def test_a_season_with_no_session_times_file_counts_every_weekend_as_a_sprint() -> None:
    rows = replace(ROWS, scheduled_seasons=frozenset())
    with pytest.raises(ValueError, match="before round 2's sprint"):
        assemble(rows, NOW)


def test_an_earlier_race_without_a_result_still_counts_as_left_to_run() -> None:
    # Round 3's results are in, round 2's aren't: its points are still to win
    rows = replace(ROWS, results=tuple(x for x in _RESULTS if x["race_id"] != 2))
    moment = assemble(rows, NOW)
    assert moment.snapshot.after_round == 3
    assert [r.round for r in moment.snapshot.remaining] == [2, 4, 5]
    # Round 2 isn't the next race: it's behind the view
    assert moment.snapshot.next_race is not None
    assert moment.snapshot.next_race.round == 5


def test_a_race_without_a_start_time_counts_once_it_has_results() -> None:
    # Round 4 (a date, no start time) has a result and the standings after it
    results = (
        *_RESULTS,
        _result(4, _A, 1, 25),
        _result(4, _B, 2, 18),
        _result(4, _C, 3, 15),
    )
    standings = tuple(
        {**s, "id": s["id"] + 1000, "round": 4, "points": p, "wins": w}
        for s, p, w in zip(ROWS.standings, (50, 43, 30, 123), (2, 2, 0, 4), strict=True)
    )
    rows = replace(ROWS, results=results, standings=(*ROWS.standings, *standings))
    moment = assemble(rows, datetime(2026, 3, 23, 14, tzinfo=UTC))
    assert moment.snapshot.after_round == 4
    assert [r.round for r in moment.snapshot.remaining] == [5]
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 50, 2), ("BBB", 43, 2), ("CCC", 30, 0)]
    # It's still never a view's race
    assert moment.choice.view is View.RACE_WEEK
    assert moment.snapshot.next_race is not None
    assert moment.snapshot.next_race.round == 5


def _after_round_4_sprint(kinds: set[str]) -> Rows:
    """Round 4 a sprint weekend, its sprint stored for ``kinds`` only (the
    refresh stores each kind on its own, so one can fail)."""
    race = Session("race", date(2026, 3, 22), None)
    sprint = RoundSchedule(2026, 4, "Round 4 Grand Prix", "four", True, (race,))
    stored = []
    if "driver" in kinds:
        stored += [
            {**_standing("driver", _B, 1, 33, 2), "id": 41, "round": 4},
            {**_standing("driver", _A, 2, 30, 1), "id": 42, "round": 4},
            {**_standing("driver", _C, 3, 21, 0), "id": 43, "round": 4},
        ]
    if "constructor" in kinds:
        stored.append({**_standing("constructor", 1, 1, 84, 3), "id": 44, "round": 4})
    return replace(
        ROWS, schedules={(2026, 4): sprint}, standings=(*ROWS.standings, *stored)
    )


def test_a_sprint_stored_for_both_kinds_is_no_longer_left_to_win() -> None:
    moment = assemble(_after_round_4_sprint({"driver", "constructor"}), NOW)
    assert moment.snapshot.after_round == 3
    assert moment.snapshot.standings[0].points == 33
    assert moment.snapshot.remaining[0].sprint_run is True


@pytest.mark.parametrize("kind", ["driver", "constructor"])
def test_a_sprint_stored_for_one_kind_still_counts_as_left_to_win(kind: str) -> None:
    # Taking it as run would leave the other kind's sprint points out of the
    # points still to win, and a title could read as decided too early
    moment = assemble(_after_round_4_sprint({kind}), NOW)
    assert moment.snapshot.remaining[0].round == 4
    assert moment.snapshot.remaining[0].sprint_run is False
