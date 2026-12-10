"""The briefing snapshot's title maths on hand-built rows: standings that lag
behind the results, and races without a start time."""

import logging
from collections.abc import Sequence
from dataclasses import replace
from datetime import UTC, date, datetime

import pytest

from app.briefing import snapshot
from app.briefing.clock import View
from app.briefing.lines import build_briefing
from app.briefing.snapshot import Rows, assemble, load_rows
from app.ingestion import generate_knowledge as gk
from app.schedule import RoundSchedule, Session
from tests.fake_supabase import FakeSupabase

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


def _result(race: int, driver: int, position: int | None, points: float) -> dict:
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
    # A session times file with every round and no sprint weekend in it; each
    # race's day, and no start time (rounds 1 to 3 and 5 have theirs stored)
    schedules={
        (2026, r["round"]): RoundSchedule(
            2026,
            r["round"],
            r["name"],
            f"c{r['round']}",
            False,
            (Session("race", date.fromisoformat(r["date"]), None),),
        )
        for r in _RACES
    },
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


_D, _E = 4, 5
_FIVE_DRIVERS = {
    **ROWS.drivers,
    _D: {"code": "DDD", "surname": "Dahl", "forename": "Di", "ref": "dahl"},
    _E: {"code": "EEE", "surname": "Ek", "forename": "Ed", "ref": "ek"},
}


def test_each_driver_counts_his_grand_prix_podiums_and_starts_from_pole() -> None:
    # As ROWS, but B starts round 3 fourth and still wins it, while D starts
    # it from pole and finishes fourth: a podium and a pole start each count
    # on their own
    rows = replace(
        ROWS,
        results=(
            *_RESULTS[:6],
            {**_result(3, _B, 1, 2), "grid": 4},
            *_RESULTS[7:],
            {**_result(3, _D, 4, 0), "grid": 1},
        ),
        drivers=_FIVE_DRIVERS,
    )
    moment = assemble(rows, NOW)
    counts = {d.code: (d.podiums, d.poles) for d in moment.snapshot.standings}
    assert counts["AAA"] == (3, 1)
    assert counts["BBB"] == (3, 1)
    assert counts["CCC"] == (3, 0)
    assert counts["DDD"] == (0, 1)


def test_a_round_without_results_leaves_the_podiums_and_poles_uncounted() -> None:
    # Round 1 is in the calendar with no result, as in the void round above:
    # its podium can't be told, so no count is given rather than a short one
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
    assert [(d.podiums, d.poles) for d in moment.snapshot.standings] == [
        (None, None)
    ] * 3


def test_standings_rebuilt_over_rounds_without_results_refuse_rather_than_guess() -> (
    None
):
    # Round 2's standings put A (two seconds, 36) ahead of B (a third and a
    # fifth, 25). Only round 3's results are stored: A tenth for 1 point, B
    # fourth for 12, level on 37. Countback over round 3 alone would put B
    # ahead on fourth places; the whole season keeps A ahead on seconds
    rows = replace(
        ROWS,
        results=(
            _result(3, _C, 1, 25),
            _result(3, _D, 2, 18),
            _result(3, _E, 3, 15),
            _result(3, _B, 4, 12),
            _result(3, _A, 10, 1),
        ),
        standings=(
            _stored("driver", 2, _C, 1, 50, 2),
            _stored("driver", 2, _A, 2, 36, 0),
            _stored("driver", 2, _B, 3, 25, 0),
            _stored("constructor", 2, 1, 1, 111, 2),
        ),
        drivers=_FIVE_DRIVERS,
    )
    with pytest.raises(ValueError, match="no results stored for 2026 round 1, 2:"):
        assemble(rows, NOW)


def _sprint_saturday_round_3(results: Sequence[dict]) -> Rows:
    """Round 3 a sprint weekend, its standings stored after its sprint and not
    again after its Grand Prix: 2 wins (rounds 1 and 2), A 3 points clear."""
    sprint = RoundSchedule(2026, 3, "Round 3 Grand Prix", "three", True, ())
    return replace(
        ROWS,
        results=tuple(results),
        standings=(
            _stored("driver", 3, _A, 1, 43, 1),
            _stored("driver", 3, _B, 2, 40, 1),
            _stored("driver", 3, _C, 3, 20, 0),
            _stored("constructor", 3, 1, 1, 103, 2),
        ),
        schedules={**ROWS.schedules, (2026, 3): sprint},
    )


# Round 3's Grand Prix: B wins, A third with no points (made up)
_ROUND_3 = (_result(3, _B, 1, 25), _result(3, _C, 2, 18), _result(3, _A, 3, 0))


def test_standings_stored_after_a_sprint_get_its_grand_prix_from_the_results() -> None:
    # Every round's results are in: 2 wins for 3 rounds run, so round 3's
    # Grand Prix is added
    moment = assemble(_sprint_saturday_round_3((*_RESULTS[:6], *_ROUND_3)), NOW)
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("BBB", 65, 2), ("AAA", 43, 1), ("CCC", 38, 0)]


@pytest.mark.parametrize(
    ("results", "missing"),
    [
        pytest.param(_ROUND_3, "1, 2", id="only-round-3"),
        pytest.param((*_RESULTS[:3], *_ROUND_3), "2", id="round-2-missing"),
    ],
)
def test_standings_stored_on_a_sprint_weekend_refuse_over_a_round_without_results(
    results: Sequence[dict], missing: str
) -> None:
    # 2 wins could be rounds 1 and 2 before round 3's Grand Prix, or round 3's
    # Grand Prix after one cancelled: without every round's results the two
    # look the same, and the first would leave round 3's Grand Prix out
    refusal = f"no results stored for 2026 round {missing}:"
    with pytest.raises(ValueError, match=refusal):
        assemble(_sprint_saturday_round_3(results), NOW)


# B won round 1, so the stored table puts B ahead of A: the opposite of their
# ids, so neither order can pass for the other
_B_LEADS_AFTER_ROUND_1 = (
    _stored("driver", 1, _B, 1, 25, 1),
    _stored("driver", 1, _A, 2, 18, 0),
    _stored("driver", 1, _C, 3, 15, 0),
    _stored("constructor", 1, 1, 1, 58, 1),
)
_ROUNDS_1_2 = (
    _result(1, _B, 1, 25),
    _result(1, _A, 2, 18),
    _result(1, _C, 3, 15),
    _result(2, _A, 1, 25),
    _result(2, _B, 2, 18),
    _result(2, _C, 3, 15),
)


def test_a_tie_on_points_and_wins_goes_to_second_places() -> None:
    # Round 3 (made-up points): C wins, A second, B third. Level on 48 with a
    # win each, A's two seconds beat B's one
    rows = replace(
        ROWS,
        results=(
            *_ROUNDS_1_2,
            _result(3, _C, 1, 10),
            _result(3, _A, 2, 5),
            _result(3, _B, 3, 5),
        ),
        standings=_B_LEADS_AFTER_ROUND_1,
    )
    order = [(d.code, d.points, d.wins) for d in assemble(rows, NOW).snapshot.standings]
    assert order == [("AAA", 48, 1), ("BBB", 48, 1), ("CCC", 40, 1)]


def test_a_tie_down_to_the_deepest_place_goes_on_that_place() -> None:
    # Round 3: A fourth with no points (made up), B not classified. Level on
    # 43, a win and a second each, no thirds: A's fourth place decides
    rows = replace(
        ROWS,
        results=(
            *_ROUNDS_1_2,
            _result(3, _C, 1, 25),
            _result(3, _D, 2, 18),
            _result(3, _E, 3, 15),
            _result(3, _A, 4, 0),
            _result(3, _B, None, 0),
        ),
        standings=_B_LEADS_AFTER_ROUND_1,
        drivers=_FIVE_DRIVERS,
    )
    order = [(d.code, d.points) for d in assemble(rows, NOW).snapshot.standings]
    assert order[:3] == [("CCC", 55), ("AAA", 43), ("BBB", 43)]


def test_a_tie_on_every_place_keeps_the_stored_order() -> None:
    # After round 2, A and B have 43, a win and a second each: nothing in
    # the results splits them, so B stays ahead, as stored after round 1
    rows = replace(ROWS, results=_ROUNDS_1_2, standings=_B_LEADS_AFTER_ROUND_1)
    moment = assemble(rows, datetime(2026, 3, 9, 14, tzinfo=UTC))
    assert moment.snapshot.after_round == 2
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("BBB", 43, 1), ("AAA", 43, 1), ("CCC", 30, 0)]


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
        schedules={**ROWS.schedules, (2026, 2): sprint},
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
    # It's never a view's race, but it comes before round 5, so it's the next
    # race, by its date
    assert moment.choice.view is View.AFTER_RACE
    assert moment.snapshot.next_race is not None
    assert (moment.snapshot.next_race.round, moment.snapshot.next_race.timed) == (
        4,
        False,
    )


def test_standings_that_stop_before_a_sprint_weekend_refuse_rather_than_guess() -> None:
    # The results hold Grands Prix only, so round 2's sprint points would be missing
    sprint = RoundSchedule(2026, 2, "Round 2 Grand Prix", "two", True, ())
    rows = replace(ROWS, schedules={**ROWS.schedules, (2026, 2): sprint})
    with pytest.raises(ValueError, match="before round 2's sprint"):
        assemble(rows, NOW)


def test_a_round_the_session_times_file_doesnt_match_counts_as_a_sprint() -> None:
    # load_rows leaves out a round whose circuit isn't the stored race's: the
    # season has a file, so the round's sprint isn't known, as with no file
    schedules = {k: v for k, v in ROWS.schedules.items() if k != (2026, 2)}
    with pytest.raises(ValueError, match="before round 2's sprint"):
        assemble(replace(ROWS, schedules=schedules), NOW)


def test_a_season_with_no_session_times_file_counts_every_weekend_as_a_sprint() -> None:
    rows = replace(ROWS, scheduled_seasons=frozenset())
    with pytest.raises(ValueError, match="before round 2's sprint"):
        assemble(rows, NOW)


def test_an_earlier_race_without_a_result_still_counts_as_left_to_run() -> None:
    # Round 3's results are in, round 2's aren't: its points are still to win.
    # Round 3 has no sprint, so its standings were stored after its Grand
    # Prix and are used as they are
    rows = replace(
        ROWS,
        results=tuple(x for x in _RESULTS if x["race_id"] != 2),
        standings=(
            _stored("driver", 3, _A, 1, 25, 1),
            _stored("driver", 3, _B, 2, 20, 1),
            _stored("driver", 3, _C, 3, 15, 0),
            _stored("constructor", 3, 1, 1, 60, 2),
        ),
    )
    moment = assemble(rows, NOW)
    assert moment.snapshot.after_round == 3
    order = [(d.code, d.points, d.wins) for d in moment.snapshot.standings]
    assert order == [("AAA", 25, 1), ("BBB", 20, 1), ("CCC", 15, 0)]
    assert [r.round for r in moment.snapshot.remaining] == [2, 4, 5]
    # Round 2 isn't the next race: it's behind the view. Round 4 is, by its date
    assert moment.snapshot.next_race is not None
    assert moment.snapshot.next_race.round == 4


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
        ROWS,
        schedules={**ROWS.schedules, (2026, 4): sprint},
        standings=(*ROWS.standings, *stored),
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


def test_after_a_race_an_untimed_next_race_is_given_by_its_date() -> None:
    # Rounds 4 and 5 have dates but no start times: the next race is round 4,
    # by its date, not "no dates yet" (or a 503 for the 72 hours). Each day is
    # the stored date in any zone: midday UTC would read as Monday in Auckland
    rows = replace(ROWS, races=(*_RACES[:4], {**_RACES[4], "time": None}))
    moment = assemble(rows, NOW)
    assert moment.choice.view is View.AFTER_RACE
    nx = moment.snapshot.next_race
    assert nx is not None
    assert (nx.round, nx.timed) == (4, False)
    # The page's next-race panel gives it by its date; the lines name no race
    b = build_briefing(View.AFTER_RACE, moment.snapshot, "Pacific/Auckland")
    assert "NEXT RACE" not in [line.tag for line in b.lines]


def test_the_off_season_gives_next_seasons_first_date_before_its_start_times() -> None:
    # 2026 is over after round 3, and 2027's calendar is in with dates only
    next_season = (
        {**_RACES[0], "id": 101, "season": 2027, "date": "2027-03-07", "time": None},
        {**_RACES[1], "id": 102, "season": 2027, "date": "2027-03-14", "time": None},
    )
    rows = replace(ROWS, races=(*_RACES[:3], *next_season))
    moment = assemble(rows, datetime(2026, 3, 20, 14, tzinfo=UTC))
    assert moment.choice.view is View.OFF_SEASON
    nx = moment.snapshot.next_race
    assert nx is not None
    assert (nx.season, nx.round, nx.timed) == (2027, 1, False)
    assert nx.start == datetime(2027, 3, 7, 12, tzinfo=UTC)
    b = build_briefing(View.OFF_SEASON, moment.snapshot, "Pacific/Auckland")
    assert b.lines[-1].tag == "NEXT SEASON"
    assert b.lines[-1].call == "2027 starts Sun 7 Mar at the Round 1 Grand Prix."
    # The season's last race with a result rides along for the off-season
    last = moment.snapshot.last_race
    assert last is not None
    assert (last.season, last.round) == (2026, 3)


def test_the_off_season_opens_on_an_untimed_first_race_before_a_timed_second() -> None:
    # 2027's round 1 has a date but no start time yet, round 2 has both: the
    # season starts at round 1, not on round 2's date
    next_season = (
        {**_RACES[0], "id": 101, "season": 2027, "date": "2027-03-07", "time": None},
        {**_RACES[1], "id": 102, "season": 2027, "date": "2027-03-14"},
    )
    rows = replace(ROWS, races=(*_RACES[:3], *next_season))
    moment = assemble(rows, datetime(2026, 3, 20, 14, tzinfo=UTC))
    assert moment.choice.view is View.OFF_SEASON
    nx = moment.snapshot.next_race
    assert nx is not None
    assert (nx.season, nx.round, nx.timed) == (2027, 1, False)
    b = build_briefing(View.OFF_SEASON, moment.snapshot, "UTC")
    assert b.lines[-1].call == "2027 starts Sun 7 Mar at the Round 1 Grand Prix."


def test_after_a_race_a_timed_race_before_an_untimed_one_stays_next() -> None:
    # Round 4 timed after all, round 5 without a time: round 4 is next
    rows = replace(
        ROWS,
        races=(
            *_RACES[:3],
            {**_RACES[3], "time": "14:00:00"},
            {**_RACES[4], "time": None},
        ),
    )
    moment = assemble(rows, NOW)
    assert moment.choice.view is View.AFTER_RACE
    nx = moment.snapshot.next_race
    assert nx is not None
    assert (nx.round, nx.timed) == (4, True)


def test_an_untimed_race_this_season_doesnt_open_the_next_one() -> None:
    # The off-season's next race opens a later season: round 3, with a date
    # but no start time and no result, stays out of it
    rows = replace(ROWS, races=(*_RACES[:2], {**_RACES[2], "time": None}))
    rows = replace(rows, results=_RESULTS[:6])
    moment = assemble(rows, datetime(2026, 3, 13, 14, tzinfo=UTC))
    assert moment.choice.view is View.OFF_SEASON
    assert moment.snapshot.next_race is None
    build_briefing(View.OFF_SEASON, moment.snapshot, "UTC")


# 2027's first race, timed, with nothing stored yet: its race week shows
# last season's champions
_OPENER_2027 = {
    "id": 201,
    "season": 2027,
    "round": 1,
    "name": "Round 1 Grand Prix",
    "circuit_id": None,
    "date": "2027-03-07",
    "time": "14:00:00",
}
_RACE_WEEK_2027 = datetime(2027, 3, 3, 14, tzinfo=UTC)


def _reigning_rows(*stored: tuple[str, int], rounds: int = 3) -> Rows:
    """ROWS with a 2026 of ``rounds`` rounds (run to round 3; by default it
    ends there) and 2027's opener, with each (kind, round) in ``stored`` adding
    that table's top row after that round of 2026."""
    tops = {"driver": (_B, 27, 2), "constructor": (1, 60, 3)}
    extra = tuple(
        {
            **_standing(kind, tops[kind][0], 1, tops[kind][1], tops[kind][2]),
            "id": 500 + i,
            "round": rnd,
        }
        for i, (kind, rnd) in enumerate(stored)
    )
    return replace(
        ROWS,
        races=(*_RACES[:rounds], _OPENER_2027),
        standings=(*ROWS.standings, *extra),
    )


def test_last_seasons_champions_need_standings_that_reach_its_last_round() -> None:
    # 2026 ends at round 3; both tables are stored after it
    moment = assemble(
        _reigning_rows(("driver", 3), ("constructor", 3)), _RACE_WEEK_2027
    )
    assert moment.choice.view is View.RACE_WEEK
    reigning = moment.snapshot.reigning
    assert reigning is not None
    assert (reigning.season, reigning.champion.code, reigning.champion.points) == (
        2026,
        "BBB",
        27,
    )
    assert reigning.team.points == 60


def test_standings_that_stop_before_the_last_result_name_no_champion() -> None:
    # Only round 1's standings are stored: round 3's results could have changed
    # the leader (here they did, A to B), so no champion is named
    moment = assemble(_reigning_rows(), _RACE_WEEK_2027)
    assert moment.choice.view is View.RACE_WEEK
    assert moment.snapshot.reigning is None
    build_briefing(View.RACE_WEEK, moment.snapshot, "UTC")


@pytest.mark.parametrize("short", ["driver", "constructor"])
def test_one_table_short_of_the_last_result_names_no_champion(short: str) -> None:
    other = "constructor" if short == "driver" else "driver"
    moment = assemble(_reigning_rows((other, 3), (short, 2)), _RACE_WEEK_2027)
    assert moment.snapshot.reigning is None


def test_a_finale_with_nothing_stored_names_no_champion() -> None:
    # 2026 has 5 rounds, but its results and both tables stop at round 3, as
    # after a refresh that failed outright: rounds 4 and 5 could have changed
    # either title
    rows = _reigning_rows(("driver", 3), ("constructor", 3), rounds=5)
    moment = assemble(rows, _RACE_WEEK_2027)
    assert moment.snapshot.reigning is None
    build_briefing(View.RACE_WEEK, moment.snapshot, "UTC")


def test_a_table_short_of_the_finale_names_no_champion_past_the_last_result() -> None:
    # 2026 ends at round 4, whose results aren't stored: the drivers' table
    # reaches it, the constructors' stops at round 3 with the last results, so
    # round 4 could have changed the constructors' title
    rows = _reigning_rows(("driver", 4), ("constructor", 3), rounds=4)
    assert assemble(rows, _RACE_WEEK_2027).snapshot.reigning is None


def _sprint_finale(rows: Rows) -> Rows:
    """``rows`` with 2026's round 3, its last with results, a sprint weekend."""
    sprint = replace(rows.schedules[(2026, 3)], sprint=True)
    return replace(rows, schedules={**rows.schedules, (2026, 3): sprint})


def _whole_tables(
    rnd: int, drivers: tuple[tuple[int, float, int], ...], team_points: float
) -> Rows:
    """2026, ending at round ``rnd``, with its two tables stored whole there:
    ``drivers`` in order as (driver, points, wins), the one team's points as
    given and its wins their sum."""
    tables = (
        *(("driver", d, pos, pts, w) for pos, (d, pts, w) in enumerate(drivers, 1)),
        ("constructor", 1, 1, team_points, sum(w for _, _, w in drivers)),
    )
    standings = tuple(
        {**_standing(*s), "id": 600 + i, "round": rnd} for i, s in enumerate(tables)
    )
    return replace(
        ROWS,
        races=(*_RACES[:rnd], _OPENER_2027),
        standings=(*ROWS.standings, *standings),
    )


def test_a_sprint_finales_standings_stored_after_its_sprint_name_no_champion() -> None:
    # Their wins count rounds 1 and 2 only: stored after round 3's sprint, they
    # lack its Grand Prix, which could still have changed the champion
    rows = _sprint_finale(_whole_tables(3, ((_A, 43, 1), (_B, 40, 1), (_C, 15, 0)), 98))
    moment = assemble(rows, _RACE_WEEK_2027)
    assert moment.snapshot.reigning is None
    build_briefing(View.RACE_WEEK, moment.snapshot, "UTC")


def test_a_sprint_finales_standings_with_its_grand_prix_name_their_leader() -> None:
    # Three wins for three Grands Prix: stored after round 3's Grand Prix
    rows = _sprint_finale(_whole_tables(3, ((_A, 43, 1), (_B, 40, 2), (_C, 15, 0)), 98))
    reigning = assemble(rows, _RACE_WEEK_2027).snapshot.reigning
    assert reigning is not None
    assert (reigning.champion.code, reigning.champion.points) == ("AAA", 43)
    assert reigning.team.points == 98


def test_a_round_with_no_results_doesnt_hide_a_sprint_finales_grand_prix() -> None:
    # Round 2's results are missing, so two rounds have results: round 3's
    # tables, stored after its sprint, hold two wins, which match those two
    # rounds but still lack round 3's Grand Prix
    rows = _sprint_finale(_whole_tables(3, ((_A, 43, 1), (_B, 40, 1), (_C, 15, 0)), 98))
    round_2 = {r["id"] for r in _RACES if r["round"] == 2}
    rows = replace(
        rows, results=tuple(x for x in rows.results if x["race_id"] not in round_2)
    )
    assert assemble(rows, _RACE_WEEK_2027).snapshot.reigning is None


def test_a_season_with_only_top_rows_names_no_champion_on_a_sprint_finale() -> None:
    # Further back the briefing loads each table's top row only: on a sprint
    # finale its wins alone can't show the Grand Prix is in, so none is named
    # (the first reigning test names one when the finale has no sprint)
    rows = _sprint_finale(_reigning_rows(("driver", 3), ("constructor", 3)))
    assert assemble(rows, _RACE_WEEK_2027).snapshot.reigning is None


def test_standings_stored_past_the_last_result_still_name_their_leader() -> None:
    # 2026 ends at round 4, whose tables are stored, its Grand Prix win
    # included, though its results aren't yet: the latest stored round still
    # names the champion (B on 27), not an order rebuilt to round 3
    rows = _whole_tables(4, ((_B, 27, 3), (_A, 25, 1), (_C, 15, 0)), 67)
    moment = assemble(rows, _RACE_WEEK_2027)
    reigning = moment.snapshot.reigning
    assert reigning is not None
    assert (reigning.champion.code, reigning.champion.points) == ("BBB", 27)


def _fake_db(no_circuit: int = 0) -> FakeSupabase:
    """ROWS as database tables, each race at its own circuit (c1 to c5).

    Round `no_circuit`, if given, is stored with no circuit.
    """
    return FakeSupabase(
        {
            "races": [
                {**r, "circuit_id": None if r["round"] == no_circuit else r["round"]}
                for r in _RACES
            ],
            "circuits": [
                {"id": r, "ref": f"c{r}", "name": f"Circuit {r}", "location": "X"}
                for r in range(1, 6)
            ],
            "race_results": list(_RESULTS),
            "standings": list(ROWS.standings),
            "drivers": [{"id": i, **d} for i, d in ROWS.drivers.items()],
            "constructors": [{"id": i, **c} for i, c in ROWS.constructors.items()],
        }
    )


def test_a_session_times_round_at_another_circuit_isnt_used(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # The file's round 4 is at another circuit (a calendar renumbered after
    # the file was written), with a start time: the stored round 4 doesn't
    # take that time, and counts as a sprint weekend
    elsewhere = RoundSchedule(
        2026,
        4,
        "Another Grand Prix",
        "elsewhere",
        False,
        (Session("race", date(2026, 3, 22), datetime(2026, 3, 22, 5, tzinfo=UTC)),),
    )
    file_rounds = [*(r for r in ROWS.schedules.values() if r.round != 4), elsewhere]
    with caplog.at_level(logging.WARNING, logger="app.briefing.snapshot"):
        rows = load_rows(
            _fake_db(), lambda season: file_rounds if season == 2026 else []
        )
    assert (2026, 4) not in rows.schedules
    assert (2026, 3) in rows.schedules
    assert any(
        "2026 round 4 (elsewhere in the file, c4 stored)" in r.getMessage()
        for r in caplog.records
    )
    round_4 = assemble(rows, NOW).snapshot.remaining[0]
    assert (round_4.round, round_4.timed, round_4.sprint) == (4, False, True)
    assert round_4.sessions == ()


def test_a_stored_race_with_no_circuit_is_logged_too(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # Round 4 is stored with no circuit, so it can't be matched to the file's
    # round 4: it gets no session times, and the warning names it
    file_rounds = list(ROWS.schedules.values())
    with caplog.at_level(logging.WARNING, logger="app.briefing.snapshot"):
        rows = load_rows(
            _fake_db(no_circuit=4),
            lambda season: file_rounds if season == 2026 else [],
        )
    assert (2026, 4) not in rows.schedules
    assert (2026, 3) in rows.schedules
    assert any(
        "2026 round 4 (c4 in the file, no circuit stored)" in r.getMessage()
        for r in caplog.records
    )


def test_a_stored_round_the_file_doesnt_list_is_logged_too(
    caplog: pytest.LogCaptureFixture,
) -> None:
    # The file stops at round 4 (written before round 5 joined the calendar):
    # round 5 counts as a sprint weekend, and the warning names it
    file_rounds = [r for r in ROWS.schedules.values() if r.round != 5]
    with caplog.at_level(logging.WARNING, logger="app.briefing.snapshot"):
        rows = load_rows(
            _fake_db(), lambda season: file_rounds if season == 2026 else []
        )
    assert (2026, 5) not in rows.schedules
    assert any(
        "2026 round 5 (not in the file)" in r.getMessage() for r in caplog.records
    )


def test_a_race_without_a_start_time_is_logged_once_per_load(
    caplog: pytest.LogCaptureFixture,
) -> None:
    no_sprints = list(ROWS.schedules.values())
    with caplog.at_level(logging.WARNING, logger="app.briefing.snapshot"):
        rows = load_rows(
            _fake_db(), lambda season: no_sprints if season == 2026 else []
        )
        for _ in range(3):
            assemble(rows, NOW)
    warnings = [
        r.getMessage() for r in caplog.records if r.name == "app.briefing.snapshot"
    ]
    assert len(warnings) == 1, warnings
    assert "2026 round 4" in warnings[0]


# ── After a race: who gained the most places and who retired ──


def test_the_results_query_reads_the_position_text_the_status_and_the_laps() -> None:
    # The fake database ignores the column list, so only this sees a missing column
    columns = {c.strip() for c in snapshot._RESULT_COLUMNS.split(",")}
    assert {"position_text", "status", "laps", "grid", "position"} <= columns


_ROWS_OUT = Rows(
    drivers={
        1: {"code": "ANT", "surname": "Antonelli"},
        2: {"code": "PER", "surname": "Pérez"},
        3: {"code": "LEC", "surname": "Leclerc"},
        4: {"code": "STR", "surname": "Stroll"},
        5: {"code": "ALO", "surname": "Alonso"},
        6: {"code": "OCO", "surname": "Ocon"},
        7: {"code": "GAS", "surname": "Gasly"},
        8: {"code": "HUL", "surname": "Hülkenberg"},
    },
    constructors={10: {"name": "Mercedes"}, 11: {"name": "Aston Martin"}},
)


# Jolpica's usual status for each position text, unless a row says otherwise
_STATUS = {
    "R": "Retired",
    "D": "Disqualified",
    "W": "Did not start",
    "N": "Not classified",
}


def _row(
    driver: int,
    position: int,
    text: str,
    grid: int,
    laps: int | None,
    status: str | None = None,
) -> dict:
    return {
        "driver_id": driver,
        "constructor_id": 10 if driver == 1 else 11,
        "position": position,
        "position_text": text,
        "status": status or _STATUS.get(text, "Finished"),
        "grid": grid,
        "laps": laps,
    }


def test_a_retirement_is_the_race_docs_and_the_first_out_comes_first() -> None:
    results = [
        _row(1, 1, "1", 2, 57),
        _row(2, 2, "2", 7, 56, "+1 Lap"),
        # Classified, but stopped two laps from the end (Las Vegas 2026's Alonso)
        _row(3, 3, "3", 1, 55, "Retired"),
        _row(4, 4, "R", 3, 25),
        _row(5, 5, "R", 4, 12),
        # Withdrawn mid-race, with laps done (Mexico 2019's Hülkenberg)
        _row(8, 6, "W", 8, 30, "Withdrew"),
        # Disqualified, and withdrawn before the start: neither retired
        _row(6, 7, "D", 5, 57),
        _row(7, 8, "W", 6, 0),
    ]
    out = snapshot._retired(_ROWS_OUT, results)
    assert out is not None
    assert [(r.last, r.laps, r.team) for r in out] == [
        ("Alonso", 12, "Aston Martin"),
        ("Stroll", 25, "Aston Martin"),
        ("Hülkenberg", 30, "Aston Martin"),
        ("Leclerc", 55, "Aston Martin"),
    ]
    # The page names the drivers the race docs count, so the chat agrees with it
    surnames = {k: d["surname"] for k, d in _ROWS_OUT.drivers.items()}
    docs = {surnames[x["driver_id"]] for x in results if gk._is_dnf(x)}
    assert {r.last for r in out} == docs


def test_results_that_cant_tell_every_retirement_give_no_out_line() -> None:
    results = [_row(1, 1, "1", 2, 57), _row(4, 2, "R", 3, 25), _row(5, 3, "3", 4, 57)]
    assert snapshot._retired(_ROWS_OUT, results) is not None
    # One result without its status: a retirement can't be told from a finish
    unknown = [*results[:2], {**results[2], "status": None}]
    assert snapshot._retired(_ROWS_OUT, unknown) is None
    # A retirement without its laps can't be put in order or given a lap
    no_laps = [results[0], {**results[1], "laps": None}, results[2]]
    assert snapshot._retired(_ROWS_OUT, no_laps) is None


def test_the_climber_is_classified_and_a_pit_lane_start_is_the_back() -> None:
    results = [
        _row(1, 1, "1", 2, 57),
        _row(2, 2, "2", 7, 57),
        # From the pit lane: the back of the field (sixth of six, so up 3)
        _row(3, 3, "3", 0, 57),
        # Not classified, from the back: never the climber
        _row(4, 4, "N", 6, 40),
        _row(5, 5, "R", 5, 12),
        _row(6, 6, "6", 1, 57),
    ]
    climber = snapshot._climber(_ROWS_OUT, results)
    assert climber is not None
    # Pérez gained 5, Leclerc 3: the most places wins
    assert (climber.last, climber.grid, climber.position, climber.gained) == (
        "Pérez",
        7,
        2,
        5,
    )
    # A non-start isn't one of the cars a pit-lane start sets off behind: fifth of
    # five starters, so up 2
    pit = [r for r in results if r["driver_id"] != 2] + [_row(7, 7, "W", 7, 0)]
    climber = snapshot._climber(_ROWS_OUT, pit)
    assert climber is not None
    assert (climber.last, climber.grid, climber.gained) == ("Leclerc", 0, 2)
    # Nobody gained a place: no climber
    flat = [_row(1, 1, "1", 1, 57), _row(2, 2, "2", 2, 57)]
    assert snapshot._climber(_ROWS_OUT, flat) is None
