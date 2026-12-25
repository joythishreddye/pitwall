"""The chat's title notes: whether the drivers' title is decided, and who won
the teams' title once it is.

The chat's standings context lists the points; these add the sum a reader asks
about ("Has Antonelli won the title?", "Who won the teams' title?"), from the
briefing's title maths (app/briefing/title.py) and the season's schedule
(app/data/schedule).
"""

from __future__ import annotations

from collections.abc import Sequence, Set

from app.briefing.title import Standing, points_left, title_decided
from app.schedule import RoundSchedule


def _pts(points: float) -> str:
    return "1 point" if points == 1 else f"{points:g} points"


def _count(n: int, word: str) -> str:
    return f"1 {word}" if n == 1 else f"{n} {word}s"


def _left(
    rnd: int, schedule: Sequence[RoundSchedule], done: Set[int]
) -> tuple[int, int]:
    """The races left after round ``rnd`` (the rounds not in ``done``) and the
    sprints still to run among them."""
    left = [r for r in schedule if r.round not in done]
    # Round rnd's standings are in, so its sprint has run; any other round left
    # still has its sprint to run
    return len(left), sum(1 for r in left if r.sprint and r.round != rnd)


def title_note(
    season: int,
    rnd: int,
    standings: Sequence[tuple[str, float]],
    schedule: Sequence[RoundSchedule],
    done: Set[int],
) -> str | None:
    """Whether the season's drivers' title is decided after round ``rnd``.

    Args:
        season:    The standings' season.
        rnd:       The round the standings are after.
        standings: (name, points) in championship order.
        schedule:  The season's rounds (load_schedule). Races left are the ones
                   not in ``done``.
        done:      The rounds whose Grand Prix the standings include. Standings
                   stored after a round's sprint, before its Grand Prix, carry
                   that round's number; a round without a result (postponed, or
                   not stored yet) counts as left.

    Returns:
        One line, or None without two drivers or a schedule that lists ``rnd``.
    """
    if len(standings) < 2 or not any(r.round == rnd for r in schedule):
        return None
    (leader, first), (second, runner_up) = standings[0], standings[1]
    races, sprints = _left(rnd, schedule, done)
    if not races:
        return f"The {season} season is over: {leader} is the {season} World Champion."
    most = points_left("driver", races, sprints)
    sprint_text = _count(sprints, "sprint") if sprints else "no sprints"
    span = (
        f"with {_count(races, 'race')} left, where a driver can score at most "
        f"{most} more points in total ({sprint_text})"
    )
    if first == runner_up:
        gap = f"{leader} and {second} are level on {_pts(first)}"
    else:
        gap = f"{leader} leads {second} by {_pts(first - runner_up)}"
    if title_decided([Standing(leader, first), Standing(second, runner_up)], most):
        return (
            f"The {season} drivers' title is decided: {gap} {span}, "
            f"so {leader} is the {season} World Champion."
        )
    return f"The {season} drivers' title is still open: {gap} {span}."


def team_title_note(
    season: int,
    rnd: int,
    standings: Sequence[tuple[str, float]],
    schedule: Sequence[RoundSchedule],
    done: Set[int],
) -> str | None:
    """Who won the season's constructors' (teams') title, once it's decided.

    Decided as the briefing decides it (``cons_decided`` in
    app/briefing/lines.py): no race left, where the final order names the
    champions even level on points (countback), or a lead bigger than the most
    a team can score in the races left (a one-two: 43 a race, 15 a sprint).

    Args:
        season:    The standings' season.
        rnd:       The round the standings are after.
        standings: The teams' (name, points) in championship order.
        schedule:  The season's rounds, as for ``title_note``.
        done:      The rounds whose Grand Prix the teams' standings include, as
                   for ``title_note``.

    Returns:
        One line, or None while the title is open, without two teams, or with a
        schedule that doesn't list ``rnd``.
    """
    if len(standings) < 2 or not any(r.round == rnd for r in schedule):
        return None
    (team, first), (second, runner_up) = standings[0], standings[1]
    races, sprints = _left(rnd, schedule, done)
    if not races:
        return f"{team} won the {season} constructors' (teams') title."
    most = points_left("constructor", races, sprints)
    if not title_decided([Standing(team, first), Standing(second, runner_up)], most):
        return None
    return (
        f"{team} have won the {season} constructors' (teams') title: "
        f"{_pts(first - runner_up)} clear of {second} with {_count(races, 'race')} "
        f"left, where a team can score at most {most} more points."
    )
