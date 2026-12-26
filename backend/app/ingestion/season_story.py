"""A season's own page for the chat's knowledge base: how its titles were won.

Driver docs hold a season's totals and race docs one race each, so no page said
when the champion took the lead or where the title was decided, and the model
filled the gap: asked "How did Antonelli win the 2026 title?" it called round 13
the season's finale. This page states the story from the standings stored after
every round, with the briefing's title maths (app/briefing/title.py) and the
season's schedule file for its sprints. No language model writes any of it.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace

from app.briefing.title import Kind, Standing, points_left, title_decided
from app.schedule import RoundSchedule


@dataclass(frozen=True)
class Entry:
    """One row of the standings after a round. ``wins`` counts Grand Prix wins
    (Jolpica counts no sprint wins); None when they weren't read."""

    ref: str
    name: str
    position: int | None
    points: float
    wins: int | None = None


@dataclass(frozen=True)
class Finish:
    """One driver's Grand Prix result. ``grid`` 0 is a pit-lane start."""

    round: int
    driver_ref: str
    driver: str
    team: str
    grid: int | None
    position: int | None


@dataclass(frozen=True)
class SeasonData:
    """What the page is written from, read from the database.

    ``drivers`` and ``teams`` map each round to the standings stored after it.
    ``race_names`` maps a round to its race's stored name; the schedule's name
    stands in for a round without one.
    """

    season: int
    schedule: Sequence[RoundSchedule]
    race_names: Mapping[int, str]
    drivers: Mapping[int, Sequence[Entry]]
    teams: Mapping[int, Sequence[Entry]]
    finishes: Sequence[Finish]


def ranked(entries: Sequence[Entry]) -> list[Entry]:
    """Championship order: the stored position, then points for any without one."""
    return sorted(
        entries,
        key=lambda e: (e.position is None, e.position or 0, -e.points),
    )


def _pts(points: float) -> str:
    return "1 point" if points == 1 else f"{points:g} points"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _left_after(
    kind: Kind, rnd: int, schedule: Sequence[RoundSchedule], season: int
) -> int:
    """The most one entry could still score after round ``rnd``: the races
    after it, and their sprints, by the season's own points."""
    later = [r for r in schedule if r.round > rnd]
    return points_left(kind, len(later), sum(1 for r in later if r.sprint), season)


def decided_round(
    kind: Kind,
    by_round: Mapping[int, Sequence[Entry]],
    schedule: Sequence[RoundSchedule],
    season: int,
) -> int | None:
    """The first round after which the leader's lead was bigger than the points
    left, or None while nobody is out of reach (and for a title settled level on
    points, on countback)."""
    for rnd in sorted(by_round):
        table = [Standing(e.ref, e.points) for e in ranked(by_round[rnd])]
        if title_decided(table, _left_after(kind, rnd, schedule, season)):
            return rnd
    return None


def led_from(by_round: Mapping[int, Sequence[Entry]], ref: str) -> int | None:
    """The round from which ``ref`` led after every round up to the latest."""
    start = None
    for rnd in sorted(by_round, reverse=True):
        rows = ranked(by_round[rnd])
        if not rows or rows[0].ref != ref:
            break
        start = rnd
    return start


def _rounds_text(rounds: Sequence[int]) -> str:
    """'round 4', 'rounds 1 and 2', 'rounds 1, 4 and 6'."""
    if len(rounds) == 1:
        return f"round {rounds[0]}"
    listed = ", ".join(str(r) for r in rounds[:-1])
    return f"rounds {listed} and {rounds[-1]}"


def _grid_text(grid: int | None) -> str:
    if grid is None:
        return ""
    return " from the pit lane" if grid == 0 else f" from P{grid} on the grid"


@dataclass(frozen=True)
class _Ctx:
    """What every section shares."""

    data: SeasonData
    names: Mapping[int, str]
    latest: int
    total: int
    complete: bool
    final: list[Entry]
    team_final: list[Entry]
    teams_ok: bool

    def race(self, rnd: int) -> str:
        return f"round {rnd}, the {self.names.get(rnd, 'race')}"

    def weekend(self, rnd: int) -> str:
        """A round a title was decided at. The standings are stored once a round is
        over, so on a sprint weekend the sprint may have settled it already
        (Verstappen, Qatar 2023)."""
        sprint = any(r.round == rnd and r.sprint for r in self.data.schedule)
        return self.race(rnd) + (" weekend, its sprint included" if sprint else "")

    def team_of(self, ref: str) -> str:
        """' (Team)' from the driver's latest result, '' without one."""
        own = [f for f in self.data.finishes if f.driver_ref == ref]
        return f" ({max(own, key=lambda f: f.round).team})" if own else ""


def _frontmatter(ctx: _Ctx) -> str:
    """The top three of each table go in the refs, for the chat's logs."""
    season = ctx.data.season
    md = f"---\ncategory: season\nseason: {season}\n"
    md += "driver_refs:\n" + "".join(f"  - {e.ref}\n" for e in ctx.final[:3])
    if ctx.teams_ok and ctx.team_final:
        md += "constructor_refs:\n"
        md += "".join(f"  - {e.ref}\n" for e in ctx.team_final[:3])
    md += f"knowledge_level: all\ntags:\n  - {season}-season\n  - championship\n"
    return md + "---\n\n"


def _header(ctx: _Ctx) -> str:
    season, leader = ctx.data.season, ctx.final[0]
    md = f"# The {season} Formula 1 Season: How the Championships Were Won\n\n"
    if ctx.complete:
        md += f"**Drivers' champion:** {leader.name}{ctx.team_of(leader.ref)}, "
        md += f"{_pts(leader.points)}\n"
        if ctx.teams_ok and ctx.team_final:
            md += f"**Teams' champion:** {ctx.team_final[0].name}, "
            md += f"{_pts(ctx.team_final[0].points)}\n"
    else:
        md += f"**Leader after round {ctx.latest} of {ctx.total}:** {leader.name}"
        md += f"{ctx.team_of(leader.ref)}, {_pts(leader.points)}\n"
    return md + f"**Rounds:** {ctx.latest} of {ctx.total}\n\n"


def _drivers_story(ctx: _Ctx) -> str:
    """How the drivers' title was won, or stands: the totals, who led when, and
    where nobody could catch the leader any more."""
    data, season = ctx.data, ctx.data.season
    leader = ctx.final[0]
    second = ctx.final[1] if len(ctx.final) > 1 else None
    surname = leader.name.split()[-1]
    finishes = data.finishes
    wins = sum(1 for f in finishes if f.driver_ref == leader.ref and f.position == 1)
    podiums = sum(
        1
        for f in finishes
        if f.driver_ref == leader.ref and f.position and f.position <= 3
    )
    poles = sum(1 for f in finishes if f.driver_ref == leader.ref and f.grid == 1)
    team = ctx.team_of(leader.ref)

    if ctx.complete:
        md = f"## How {surname} won the {season} drivers' title\n\n"
        md += f"{leader.name}{team} won the {season} drivers' championship with "
        md += _pts(leader.points)
    else:
        md = f"## The {season} drivers' title after round {ctx.latest}\n\n"
        md += f"After round {ctx.latest} of {ctx.total}, {leader.name}{team} leads "
        md += f"the {season} drivers' championship with {_pts(leader.points)}"
    if second is not None:
        margin = leader.points - second.points
        rival = f"{second.name}{ctx.team_of(second.ref)}"
        if margin > 0:
            md += f", {margin:g} more than {rival}, second with {second.points:g}"
        else:
            md += f", level on points with {rival}, ahead on countback"
    run = len({f.round for f in finishes if f.position == 1})
    races = f"the {ctx.total} Grands Prix" if ctx.complete else f"the {run} run so far"
    md += (
        f". {surname} won {wins} of {races}, finished on the podium "
        f"{_plural(podiums, 'time')} and started from pole {_plural(poles, 'time')}."
        "\n\n"
    )

    start = led_from(data.drivers, leader.ref)
    if start is not None and start > 1:
        earlier = [r for r in sorted(data.drivers) if r < start]
        leaders: dict[str, list[int]] = {}
        for rnd in earlier:
            leaders.setdefault(ranked(data.drivers[rnd])[0].name, []).append(rnd)
        md += "; ".join(
            f"{name} led after {_rounds_text(rounds)}"
            for name, rounds in leaders.items()
        )
        md += f". {surname} took the lead after {ctx.race(start)}, and "
        md += (
            "led after every round from then to the end of the season. "
            if ctx.complete
            else "has led after every round since. "
        )
    elif start == 1:
        md += f"{surname} led after every round, from round 1. "

    decided = decided_round("driver", data.drivers, data.schedule, season)
    if decided is not None:
        rows = ranked(data.drivers[decided])
        later = [r for r in data.schedule if r.round > decided]
        if later:
            sprints = sum(1 for r in later if r.sprint)
            left = _plural(len(later), "race")
            worth = _left_after("driver", decided, data.schedule, season)
            if sprints:
                left += f" and {_plural(sprints, 'sprint')}"
            md += (
                f"The title was decided at {ctx.weekend(decided)}: after it "
                f"{rows[0].name} was {rows[0].points - rows[1].points:g} points "
                f"ahead of {rows[1].name} with {left} left, worth {worth} points at "
                "most, "
                "so nobody could catch up. "
            )
        else:
            where = ctx.weekend(decided)
            md += f"The title was decided at the last round, {where}. "
    elif not ctx.complete:
        worth = _left_after("driver", ctx.latest, data.schedule, season)
        md += (
            f"The title isn't decided yet: {_plural(ctx.total - ctx.latest, 'round')} "
            f"left, worth {worth} points at most. "
        )

    gaps = [
        (rows[0].points - rows[1].points, rnd)
        for rnd in sorted(data.drivers)
        if len(rows := ranked(data.drivers[rnd])) > 1 and rows[0].ref == leader.ref
    ]
    biggest = max(gaps, key=lambda g: (g[0], -g[1]), default=None)
    if biggest is not None and biggest[0] > 0:
        md += f"His biggest lead was {biggest[0]:g} points, after round {biggest[1]}."
    return md.rstrip() + "\n\n"


def _teams_story(ctx: _Ctx) -> str:
    """How the teams' title was won, or stands. A ### section, as the final tables
    are: the page is cut at each ##, and one piece has to answer who won, who came
    third and which team won, since a question about a title is given one."""
    if not ctx.teams_ok or len(ctx.team_final) < 2:
        return ""
    season = ctx.data.season
    first, second = ctx.team_final[0], ctx.team_final[1]
    margin = first.points - second.points
    if ctx.complete:
        md = f"### How {first.name} won the {season} teams' title\n\n"
        md += f"{first.name} won the {season} teams' championship with "
        md += f"{_pts(first.points)}, {margin:g} more than {second.name}, "
        md += f"second with {second.points:g}."
    else:
        md = f"### The {season} teams' title after round {ctx.latest}\n\n"
        md += f"After round {ctx.latest}, {first.name} lead the {season} teams' "
        md += f"championship with {_pts(first.points)}, {margin:g} ahead of "
        md += f"{second.name}."
    decided = decided_round("constructor", ctx.data.teams, ctx.data.schedule, season)
    if decided is not None:
        md += f" The teams' title was decided at {ctx.weekend(decided)}."
    return md + "\n\n"


def _leaders(ctx: _Ctx) -> str:
    season = ctx.data.season
    md = f"## Who led the {season} drivers' championship after each round\n\n"
    for rnd in sorted(ctx.data.drivers):
        rows = ranked(ctx.data.drivers[rnd])
        md += f"- Round {rnd}, {ctx.names.get(rnd, 'race')}: {rows[0].name}, "
        md += _pts(rows[0].points)
        if len(rows) > 1:
            gap = rows[0].points - rows[1].points
            md += (
                f", level with {rows[1].name}"
                if gap == 0
                else f", {gap:g} ahead of {rows[1].name}"
            )
        md += "\n"
    return md + "\n"


def _winners(ctx: _Ctx) -> str:
    season = ctx.data.season
    winners = sorted(
        (f for f in ctx.data.finishes if f.position == 1), key=lambda f: f.round
    )
    if not winners:
        return ""
    md = f"## {season} Grand Prix winners\n\n"
    for f in winners:
        md += f"- Round {f.round}, {ctx.names.get(f.round, 'race')}: {f.driver} "
        md += f"({f.team}){_grid_text(f.grid)}\n"
    names = {f.driver_ref: f.driver for f in winners}
    tally = sorted(
        Counter(f.driver_ref for f in winners).items(), key=lambda kv: (-kv[1], kv[0])
    )
    md += f"\nGrand Prix wins in {season}: "
    md += ", ".join(f"{names[ref]} {n}" for ref, n in tally) + ".\n"
    started = [f for f in winners if f.grid is not None]
    if started:
        back = max(started, key=lambda f: (f.grid == 0, f.grid or 0))
        if back.grid == 0 or (back.grid or 0) > 1:
            md += f"The win from furthest back: {back.driver} won the "
            md += f"{ctx.names.get(back.round, 'race')} (round {back.round})"
            md += f"{_grid_text(back.grid)}.\n"
    return md + "\n"


def _tables(ctx: _Ctx) -> str:
    season = ctx.data.season
    heading = "Final" if ctx.complete else f"After round {ctx.latest}:"
    md = f"### {heading} {season} standings\n\n"
    md += "Drivers: "
    md += ", ".join(
        f"{i}. {e.name} {e.points:g}" for i, e in enumerate(ctx.final[:10], 1)
    )
    md += ".\n"
    if ctx.teams_ok and ctx.team_final:
        md += "Teams: "
        md += ", ".join(
            f"{i}. {e.name} {e.points:g}" for i, e in enumerate(ctx.team_final, 1)
        )
        md += ".\n"
    return md + "\n"


def _has_its_grand_prix(data: SeasonData, rnd: int) -> bool:
    """Whether the drivers' standings stored after round ``rnd`` include its
    Grand Prix, not only its sprint.

    Standings stored between a round's sprint and its Grand Prix carry the
    round's number. Without the Grand Prix's result stored they can't include
    it; with it, the wins add up to the Grands Prix stored so far once it's in
    (the refresh's own check, jolpica_ingest._has_its_grand_prix). Standings
    read without their wins trust the result. A Grand Prix cancelled after its
    sprint has no result, so its round is never counted: once a later round is
    stored, season_page finds a round with no winner and writes no page (a
    rare case to handle by hand).
    """
    won = {f.round for f in data.finishes if f.position == 1}
    if rnd not in won:
        return False
    wins = [e.wins for e in data.drivers[rnd]]
    if any(w is None for w in wins):
        return True
    return sum(w or 0 for w in wins) >= sum(1 for r in won if r <= rnd)


def season_page(data: SeasonData) -> str | None:
    """The season's page in Markdown, or None when it can't be told whole.

    It needs the schedule file (for the sprints in the points left), the
    drivers' standings after every round from 1 to the latest and every one of
    those rounds' Grand Prix winners; a gap would make the story of the lead or
    the win counts wrong, so such a season gets no page. A latest round
    whose standings don't include its Grand Prix yet is left out. The teams'
    sections need the teams' standings after the same rounds.
    """
    if not data.schedule or not data.drivers:
        return None
    stored = max(data.drivers)
    if set(data.drivers) != set(range(1, stored + 1)):
        return None
    latest = stored if _has_its_grand_prix(data, stored) else stored - 1
    if latest < 1:
        return None
    if latest < stored:
        # Stored between the round's sprint and its Grand Prix: the page tells
        # the season as it stood after the round before
        data = replace(
            data,
            drivers={r: e for r, e in data.drivers.items() if r <= latest},
            teams={r: e for r, e in data.teams.items() if r <= latest},
            finishes=[f for f in data.finishes if f.round <= latest],
        )
    scheduled = {r.round for r in data.schedule}
    if latest not in scheduled:
        return None
    if not all(data.drivers[r] for r in data.drivers):
        return None
    won = {f.round for f in data.finishes if f.position == 1}
    if not set(range(1, latest + 1)) <= won:
        # A round with no Grand Prix result stored would drop out of the wins,
        # podiums, poles and winners without saying so
        return None
    ctx = _Ctx(
        data=data,
        names={r.round: r.race_name for r in data.schedule} | dict(data.race_names),
        latest=latest,
        total=len(data.schedule),
        complete=latest == max(scheduled),
        final=ranked(data.drivers[latest]),
        team_final=ranked(data.teams.get(latest, ())),
        teams_ok=set(data.teams) == set(data.drivers)
        and all(data.teams[r] for r in data.teams),
    )
    return (
        _frontmatter(ctx)
        + _header(ctx)
        + _tables(ctx)
        + _teams_story(ctx)
        + _drivers_story(ctx)
        + _leaders(ctx)
        + _winners(ctx)
    )
