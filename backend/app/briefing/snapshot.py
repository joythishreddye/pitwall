"""The briefing's data (plan U4): the database rows it reads, and the snapshot
part 2's rules take, assembled for one view at one instant.

``load_rows`` is the only part that reads the database; the route caches its
rows for a minute. Everything after it is pure, so cached rows give the right
view at any clock: the view and its snapshot are worked out per request.

Standings: the snapshot reads the stored standings after the latest round with
results. Jolpica's wins count Grand Prix wins only, so standings whose wins add
up to fewer than their round were stored before a Grand Prix:
- after round N's sprint but before its Grand Prix (a sprint Saturday), round
  N's standings hold N - 1 wins: they're used, and round N's race is marked
  ``sprint_run`` so its sprint points no longer count as still to win;
- standings that lag behind the results get the missing Grands Prix' points
  and wins added from the results, so no title reads as decided on stale
  totals. A tie on the new totals goes on countback (most wins, then most
  second places and so on). The results hold Grands Prix only, so a sprint
  weekend the stored standings don't reach yet can't be added: the snapshot
  refuses (the route answers 503) until its standings are stored.

Adding Grands Prix from the results, or telling whether standings stored on a
sprint weekend hold its Grand Prix, needs every round's results up to the
latest: a round without them is a Grand Prix cancelled or one not stored yet,
and the data can't tell which. With such a round, only standings stored after
the latest round's Grand Prix, on a weekend with no sprint, are used (they hold
every Grand Prix up to it); otherwise the snapshot refuses (503) until the
results or the standings are stored.

A race with no start time is never a view's race, but it still counts in the
points left to win, and after a race or in the off-season it's the next race
when it's the earliest one ahead, placed by its date alone.

A season with no session times file (app.schedule) counts every race still to
run as a sprint weekend: points left then come out at their most, so a title is
never called decided too early.
"""

from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time
from typing import Any

from supabase import Client

from app.briefing.clock import (
    CANCELLED_AFTER,
    Race,
    Session,
    View,
    ViewChoice,
    pick_view,
)
from app.briefing.lines import (
    Climber,
    Driver,
    LastYear,
    LatestRace,
    Placed,
    RaceInfo,
    Reigning,
    Retired,
    Snapshot,
    Team,
)
from app.db.supabase import fetch_all
from app.race_status import did_not_start, is_dnf
from app.schedule import RoundSchedule, load_schedule

logger = logging.getLogger(__name__)

# The newest season in the data and the two before it: while next season's
# calendar is already in, last year's race at a circuit is two seasons back
SEASONS = 3

_RACE_COLUMNS = "id, season, round, name, circuit_id, date, time"
# position_text, status and laps: the after-race view's CLIMBER and OUT lines
# (a retirement on the race docs' rule, app/race_status.py; laps are the laps
# completed)
_RESULT_COLUMNS = (
    "id, race_id, driver_id, constructor_id, position, position_text, status, "
    "grid, points, laps"
)
_STANDING_COLUMNS = "id, season, round, type, entity_id, position, points, wins"


@dataclass(frozen=True)
class Rows:
    """Everything the briefing reads, loaded together."""

    races: tuple[dict, ...] = ()
    circuits: Mapping[int, dict] = field(default_factory=dict)  # ref, name, location
    # Every result of the two newest seasons; podiums and pole sitters before
    results: tuple[dict, ...] = ()
    # Every standings row of the two newest seasons; P1 rows before
    standings: tuple[dict, ...] = ()
    drivers: Mapping[int, dict] = field(default_factory=dict)
    constructors: Mapping[int, dict] = field(default_factory=dict)
    # (season, round): that round in the session times file, when its circuit
    # is the stored race's (load_rows); a scheduled season's round missing
    # here counts as a sprint weekend
    schedules: Mapping[tuple[int, int], RoundSchedule] = field(default_factory=dict)
    # Seasons with a session times file, so their sprint weekends are known
    scheduled_seasons: frozenset[int] = frozenset()


def _in_chunks(
    build: Callable[[list[int]], Any], ids: Sequence[int], size: int = 100
) -> list[dict]:
    """``fetch_all`` over ``ids`` a hundred at a time, so no URL gets too long."""
    rows: list[dict] = []
    for i in range(0, len(ids), size):
        chunk = list(ids[i : i + size])
        rows.extend(fetch_all(lambda chunk=chunk: build(chunk)))
    return rows


def load_rows(
    db: Client, schedule: Callable[[int], list[RoundSchedule]] = load_schedule
) -> Rows:
    """Read everything the briefing needs: about ten queries, each narrowed by
    season or by id, none of them a whole table."""
    newest = (
        db.table("races").select("season").order("season", desc=True).limit(1).execute()
    ).data or []
    if not newest:
        return Rows()
    top = int(newest[0]["season"])
    first = top - SEASONS + 1

    races = fetch_all(
        lambda: db.table("races").select(_RACE_COLUMNS).gte("season", first).order("id")
    )
    recent = [r["id"] for r in races if r["season"] >= top - 1]
    older = [r["id"] for r in races if r["season"] < top - 1]

    def results(ids: list[int], narrow: Callable[[Any], Any]) -> list[dict]:
        return _in_chunks(
            lambda chunk: narrow(
                db.table("race_results")
                .select(_RESULT_COLUMNS)
                .in_("race_id", chunk)
                .order("id")
            ),
            ids,
        )

    result_rows = results(recent, lambda q: q)
    # Further back, only last year's podium and who started from pole
    result_rows += results(older, lambda q: q.lte("position", 3))
    result_rows += results(older, lambda q: q.eq("grid", 1))
    unique_results = {r["id"]: r for r in result_rows}

    standing_rows = fetch_all(
        lambda: db.table("standings")
        .select(_STANDING_COLUMNS)
        .gte("season", top - 1)
        .order("id")
    )
    standing_rows += fetch_all(
        lambda: db.table("standings")
        .select(_STANDING_COLUMNS)
        .gte("season", first)
        .lte("season", top - 2)
        .eq("position", 1)
        .order("id")
    )

    circuit_ids = sorted({r["circuit_id"] for r in races if r.get("circuit_id")})
    driver_ids = sorted(
        {r["driver_id"] for r in unique_results.values()}
        | {s["entity_id"] for s in standing_rows if s["type"] == "driver"}
    )
    constructor_ids = sorted(
        {r["constructor_id"] for r in unique_results.values() if r["constructor_id"]}
        | {s["entity_id"] for s in standing_rows if s["type"] == "constructor"}
    )

    def by_id(table: str, columns: str, ids: list[int]) -> dict[int, dict]:
        rows = _in_chunks(
            lambda chunk: db.table(table).select(columns).in_("id", chunk).order("id"),
            ids,
        )
        return {int(r["id"]): r for r in rows}

    circuits = by_id("circuits", "id, ref, name, location", circuit_ids)
    # Each race's circuit, to match the session times file's rounds on: a
    # calendar renumbered after the file was written would otherwise give a
    # round another race's sessions and sprint
    circuit_at = {
        (r["season"], r["round"]): circuits.get(r.get("circuit_id") or -1, {}).get(
            "ref"
        )
        for r in races
    }
    schedules: dict[tuple[int, int], RoundSchedule] = {}
    scheduled: set[int] = set()
    unmatched: list[str] = []
    for season in range(first, top + 1):
        rounds = schedule(season)
        if rounds:
            scheduled.add(season)
        for rnd in rounds:
            key = (rnd.season, rnd.round)
            if circuit_at.get(key) == rnd.circuit_ref:
                schedules[key] = rnd
            elif key in circuit_at:
                unmatched.append(
                    f"{rnd.season} round {rnd.round} ({rnd.circuit_ref} in the "
                    f"file, {circuit_at[key] or 'no circuit'} stored)"
                )
        # A stored round the file doesn't list (added after it was written)
        # counts as a sprint weekend too, so name it as well
        listed = {rnd.round for rnd in rounds}
        if rounds:
            unmatched += [
                f"{season} round {r} (not in the file)"
                for s, r in sorted(circuit_at)
                if s == season and r not in listed
            ]
    if unmatched:
        logger.warning(
            "The session times file doesn't match %s: the briefing counts each "
            "as a sprint weekend, with no session times",
            ", ".join(unmatched),
        )

    untimed = [
        f"{r['season']} round {r['round']}"
        for r in races
        if not _has_start(r, schedules.get((r["season"], r["round"])))
    ]
    if untimed:
        # Here, once per load, rather than on every request: the route caches
        # the rows
        logger.warning(
            "No start time for %s: the briefing gives their dates only",
            ", ".join(untimed),
        )

    return Rows(
        races=tuple(races),
        circuits=circuits,
        results=tuple(unique_results.values()),
        standings=tuple(standing_rows),
        drivers=by_id("drivers", "id, ref, code, forename, surname", driver_ids),
        constructors=by_id("constructors", "id, ref, name", constructor_ids),
        schedules=schedules,
        scheduled_seasons=frozenset(scheduled),
    )


# ── Assembly: pure, from the rows and the clock ──


@dataclass(frozen=True)
class PodiumPlace:
    position: int
    code: str
    driver_ref: str
    last: str
    name: str  # "Andrea Kimi Antonelli"
    team: str
    team_id: str
    grid: int


@dataclass(frozen=True)
class Moment:
    """The view at one instant and everything the page shows with it."""

    choice: ViewChoice
    snapshot: Snapshot
    race_id: int | None  # the view's race: race week's next, or the last race
    schedule: RoundSchedule | None  # the view's race in the session times file
    podium: tuple[PodiumPlace, ...]  # after a race
    photo_round: int  # the round whose photo links the faces take
    # Each driver's championship points by driver ref, which the title fight
    # picture must end on
    points_by_ref: Mapping[str, float]
    # The drivers' table the homepage shows, by code in its order: the
    # season's standings, or before its first result last season's last
    # stored table (race week shows that one); the page sends each one's photo
    table: tuple[str, ...]


@dataclass(frozen=True)
class _Race:
    row: dict
    start: datetime
    has_results: bool
    # False: a date but no start time; ``start`` is that day at midday UTC
    timed: bool = True

    @property
    def key(self) -> tuple[int, int]:
        return (self.row["season"], self.row["round"])


def race_start(row: Mapping, schedule: RoundSchedule | None) -> datetime | None:
    """A race's start in UTC: its date and time, else the session times file's
    race start, else None: such a race is never a view's race, since part 1
    needs a start instant and midnight would be a made-up time."""
    if row.get("time"):
        clock = time.fromisoformat(str(row["time"]))
        day = date.fromisoformat(str(row["date"]))
        return datetime.combine(
            day, clock.replace(tzinfo=clock.tzinfo or UTC)
        ).astimezone(UTC)
    if schedule is not None and schedule.race.start is not None:
        return schedule.race.start
    return None


def _has_start(row: Mapping, schedule: RoundSchedule | None) -> bool:
    """Whether ``race_start`` finds the race a start, without parsing it, so
    a bad row can't fail the load."""
    return bool(row.get("time")) or (
        schedule is not None
        and bool(schedule.sessions)
        and schedule.race.start is not None
    )


def _midday(day: object) -> datetime:
    """A race with a date but no start time: midday UTC stands in, for the
    title maths and the order of races still to come, never a view. The lines
    give its stored date (``RaceInfo.timed``)."""
    return datetime.combine(date.fromisoformat(str(day)), time(12, tzinfo=UTC))


def _code(driver: Mapping) -> str:
    return driver.get("code") or str(driver.get("surname", ""))[:3].upper()


def _result_in(race: _Race, now: datetime) -> bool:
    return race.has_results and race.start <= now


def _race_order(race: _Race) -> tuple[datetime, int, int]:
    return (race.start, race.row["season"], race.row["round"])


def _cancelled(race: _Race, now: datetime) -> bool:
    return not _result_in(race, now) and now >= race.start + CANCELLED_AFTER


def _sprint_weekend(rows: Rows, season: int, rnd: int) -> bool:
    if season not in rows.scheduled_seasons:
        return True
    sched = rows.schedules.get((season, rnd))
    return sched is None or sched.sprint


class _Season:
    """One season's rows, indexed."""

    def __init__(self, rows: Rows, races: Sequence[_Race], season: int) -> None:
        self.rows = rows
        self.season = season
        self.races = sorted(
            (r for r in races if r.row["season"] == season),
            key=lambda r: r.row["round"],
        )
        self.round_of = {r.row["id"]: r.row["round"] for r in self.races}
        self.results = [x for x in rows.results if x["race_id"] in self.round_of]

    def standings(self, kind: str) -> dict[int, list[dict]]:
        by_round: dict[int, list[dict]] = defaultdict(list)
        for s in self.rows.standings:
            if s["season"] == self.season and s["type"] == kind:
                by_round[s["round"]].append(s)
        return by_round

    def sprint_weekend(self, rnd: int) -> bool:
        """Whether round ``rnd`` has a sprint; yes when the season has no
        session times file or the file doesn't match the round, as in
        _race_info."""
        return _sprint_weekend(self.rows, self.season, rnd)

    def latest_team(self) -> dict[int, int]:
        """Each driver's constructor in his latest race of the season."""
        latest: dict[int, tuple[int, int]] = {}
        for x in self.results:
            rnd = self.round_of[x["race_id"]]
            if x["constructor_id"] and rnd >= latest.get(x["driver_id"], (0, 0))[0]:
                latest[x["driver_id"]] = (rnd, x["constructor_id"])
        return {did: cid for did, (_, cid) in latest.items()}


def _wins(rows: Iterable[dict]) -> int:
    return sum(r.get("wins") or 0 for r in rows)


def _rounds_run(season: _Season, upto: int) -> list[int]:
    """The rounds up to ``upto`` with Grand Prix results, in order."""
    return sorted(
        {
            season.round_of[x["race_id"]]
            for x in season.results
            if season.round_of[x["race_id"]] <= upto
        }
    )


def _gaps(season: _Season, upto: int) -> list[int]:
    """The calendar's rounds up to ``upto`` with no Grand Prix results: each is
    a Grand Prix cancelled or one whose results aren't stored yet, and the data
    can't tell which."""
    run = set(_rounds_run(season, upto))
    return [
        r.row["round"]
        for r in season.races
        if r.row["round"] <= upto and r.row["round"] not in run
    ]


def _podiums_and_poles(season: _Season, upto: int) -> dict[int, tuple[int, int]] | None:
    """Each driver's Grand Prix podiums and starts from pole (grid 1) up to
    round ``upto``, by driver id; None when a round so far has no results (a
    Grand Prix cancelled or not stored yet), since its podium can't be told."""
    if _gaps(season, upto):
        return None
    podiums: dict[int, int] = defaultdict(int)
    poles: dict[int, int] = defaultdict(int)
    for x in season.results:
        if season.round_of[x["race_id"]] > upto:
            continue
        if x.get("position") in (1, 2, 3):
            podiums[x["driver_id"]] += 1
        if x.get("grid") == 1:
            poles[x["driver_id"]] += 1
    return {d: (podiums[d], poles[d]) for d in {*podiums, *poles}}


def _covered(season: _Season, base_round: int, by_round: dict[int, list[dict]]) -> int:
    """The last round whose Grand Prix the standings stored after
    ``base_round`` hold: the round of their wins-th Grand Prix with results,
    or ``base_round`` when their wins outnumber those results.

    Their wins count Grands Prix, not rounds. The mapping is exact when every
    round up to ``base_round`` has its results; a round without them can shift
    it (a Grand Prix not stored yet has a win the results lack), so ``_table``
    rebuilds or dates standings from it only when no round lacks results.
    """
    wins = _wins(by_round[base_round])
    if wins == 0:
        return 0
    run = _rounds_run(season, base_round)
    return run[wins - 1] if wins <= len(run) else base_round


def _table(
    season: _Season, kind: str, after_round: int
) -> tuple[list[tuple[int, float, int]], bool]:
    """The championship order after ``after_round`` as (entity, points, wins),
    and whether the next round's sprint is already in it.

    Standings ahead of the results by a sprint only are used (their wins stop
    at the Grands Prix run up to ``after_round``, which a Grand Prix cancelled
    after its sprint leaves short of ``after_round``); otherwise the latest
    stored round up to ``after_round``, plus the results of any Grand Prix its
    wins show it lacks.

    Raises ValueError when that needs the results and a round up to
    ``after_round`` has none (the module docstring says why), or when it would
    have to add a sprint weekend the stored standings don't reach.
    """
    by_round = season.standings(kind)
    nxt = after_round + 1
    sprint_in = nxt in by_round and _wins(by_round[nxt]) <= len(
        _rounds_run(season, after_round)
    )
    if sprint_in:
        base_round: int | None = nxt
        covered = after_round
    else:
        base_round = max((r for r in by_round if r <= after_round), default=None)
        covered = 0 if base_round is None else _covered(season, base_round, by_round)
        # The results add the Grands Prix the standings lack, and tell whether
        # standings stored on a sprint weekend hold its Grand Prix (stored
        # after the sprint, they don't): either needs every round's results
        needs_results = covered < after_round or (
            base_round is not None and season.sprint_weekend(base_round)
        )
        gaps = _gaps(season, after_round)
        if needs_results and gaps:
            raise ValueError(
                f"no results stored for {season.season} round "
                f"{', '.join(map(str, gaps))}: the {kind} standings after round "
                f"{after_round} can't be rebuilt or dated without them"
            )

    base = by_round.get(base_round, []) if base_round is not None else []
    stored_order = sorted(
        base, key=lambda s: (s["position"] is None, s["position"] or 0)
    )
    points = {s["entity_id"]: float(s["points"] or 0) for s in stored_order}
    wins = {s["entity_id"]: int(s.get("wins") or 0) for s in stored_order}

    key = "driver_id" if kind == "driver" else "constructor_id"
    after_base = base_round or 0
    unstored = sorted(
        {
            season.round_of[x["race_id"]]
            for x in season.results
            if after_base < season.round_of[x["race_id"]] <= after_round
        }
    )
    for rnd in unstored:
        if season.sprint_weekend(rnd):
            raise ValueError(
                f"{season.season} {kind} standings stop at round {after_base}, "
                f"before round {rnd}'s sprint: the results hold no sprint points"
            )
    added = False
    for x in season.results:
        rnd = season.round_of[x["race_id"]]
        entity = x[key]
        if entity is None or not covered < rnd <= after_round:
            continue
        added = True
        points[entity] = points.get(entity, 0.0) + float(x.get("points") or 0)
        wins.setdefault(entity, 0)
        if x.get("position") == 1:
            wins[entity] += 1
    order = list(points)
    if added:
        # Re-rank on the new totals; a tie goes on countback over the season's
        # Grands Prix so far (most wins, then most seconds and so on), then
        # the stored order. Every round up to after_round has its results
        # (checked above), so the places are whole
        places: dict[int, dict[int, int]] = defaultdict(lambda: defaultdict(int))
        for x in season.results:
            pos = x.get("position")
            if (
                x[key] is not None
                and pos
                and season.round_of[x["race_id"]] <= after_round
            ):
                places[x[key]][int(pos)] += 1
        deepest = max((p for c in places.values() for p in c), default=0)
        rank = {e: i for i, e in enumerate(order)}
        # Wins come from the totals (the stored standings' wins plus the added
        # Grands Prix'), the wins the standings show
        order.sort(
            key=lambda e: (
                -points[e],
                -wins[e],
                tuple(-places[e][p] for p in range(2, deepest + 1)),
                rank[e],
            )
        )
    return [(e, points[e], wins[e]) for e in order], sprint_in


def _race_info(rows: Rows, race: _Race, sprint_run: bool = False) -> RaceInfo:
    sched = rows.schedules.get(race.key)
    circuit = rows.circuits.get(race.row.get("circuit_id") or -1, {})
    if race.row["season"] in rows.scheduled_seasons and sched is not None:
        sprint = sched.sprint
    else:
        sprint = True  # not known: count its sprint as still to win
    return RaceInfo(
        season=race.row["season"],
        round=race.row["round"],
        name=race.row["name"],
        start=race.start,
        sprint=sprint,
        circuit=circuit.get("name") or "",
        circuit_ref=circuit.get("ref") or "",
        locality=circuit.get("location") or "",
        sessions=tuple(Session(s.name, s.start) for s in sched.sessions)
        if sched
        else (),
        sprint_run=sprint_run,
        timed=race.timed,
    )


def _full_name(driver: dict) -> str:
    """'Andrea Kimi Antonelli': the forename and surname, either one if that's all."""
    return " ".join(n for n in (driver.get("forename"), driver.get("surname")) if n)


def _podium(rows: Rows, results: Iterable[dict]) -> tuple[PodiumPlace, ...]:
    top = sorted(
        (x for x in results if x.get("position") in (1, 2, 3)),
        key=lambda x: x["position"],
    )
    places = []
    for x in top:
        driver = rows.drivers.get(x["driver_id"], {})
        team = rows.constructors.get(x["constructor_id"], {})
        if x.get("grid") is None:
            raise ValueError(f"race {x['race_id']}'s podium has no grid slot")
        places.append(
            PodiumPlace(
                position=x["position"],
                code=_code(driver),
                driver_ref=driver.get("ref") or "",
                last=driver.get("surname") or "",
                name=_full_name(driver),
                team=team.get("name") or "",
                team_id=team.get("ref") or "",
                grid=int(x["grid"]),
            )
        )
    return tuple(places)


def _placed(podium: Sequence[PodiumPlace]) -> tuple[Placed, Placed, Placed]:
    first, second, third = (Placed(p.code, p.last, p.team, p.grid) for p in podium)
    return (first, second, third)


def _classified(x: Mapping) -> bool:
    """A classified finisher: a numeric position text ("1", "18")."""
    return str(x.get("position_text") or "").isdigit()


def _climber(rows: Rows, results: Sequence[dict]) -> Climber | None:
    """The classified finisher who gained the most places, the better finish on
    a tie; None when nobody gained a place. A pit-lane start (grid 0) counts as
    starting from the back of the cars that started (a non-start isn't one)."""
    best: Climber | None = None
    starters = sum(1 for x in results if not did_not_start(x))
    for x in sorted(results, key=lambda r: r.get("position") or 99):
        if not _classified(x) or x.get("grid") is None or x.get("position") is None:
            continue
        grid, position = int(x["grid"]), int(x["position"])
        start = grid if grid > 0 else starters
        gained = start - position
        if gained > 0 and (best is None or gained > best.gained):
            driver = rows.drivers.get(x["driver_id"], {})
            best = Climber(
                code=_code(driver),
                last=driver.get("surname") or "",
                team=rows.constructors.get(x["constructor_id"], {}).get("name") or "",
                grid=grid,
                position=position,
                gained=gained,
            )
    return best


def _retired(rows: Rows, results: Sequence[dict]) -> tuple[Retired, ...] | None:
    """Who retired, first out first, on the race docs' rule (app/race_status.py),
    so the page and the chat name the same drivers: not a finish, a non-start or
    a disqualification, so a classified car that stopped in the last laps
    retired too. None when a result lacks its status or a retirement its laps:
    the data then can't tell every retirement, or put them in order."""
    if not results or any(not x.get("status") for x in results):
        return None
    out = [x for x in results if is_dnf(x)]
    if any(x.get("laps") is None for x in out):
        return None
    out.sort(key=lambda x: (int(x["laps"]), x.get("position") or 99))
    return tuple(
        Retired(
            code=_code(rows.drivers.get(x["driver_id"], {})),
            last=rows.drivers.get(x["driver_id"], {}).get("surname") or "",
            team=rows.constructors.get(x["constructor_id"], {}).get("name") or "",
            laps=int(x["laps"]),
        )
        for x in out
    )


def assemble(rows: Rows, now: datetime) -> Moment:
    """The view at ``now`` and its snapshot, from ``rows``.

    Raises ValueError when the data can't make the view (a podium without its
    grid slots, say); the route answers 503 rather than a wrong page.
    """
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    now = now.astimezone(UTC)

    with_results = {x["race_id"] for x in rows.results}
    races: list[_Race] = []
    untimed: list[_Race] = []
    for row in rows.races:
        start = race_start(row, rows.schedules.get((row["season"], row["round"])))
        if start is None:
            # load_rows has logged it, once per load
            if row.get("date"):
                untimed.append(
                    _Race(
                        row,
                        _midday(row["date"]),
                        row["id"] in with_results,
                        timed=False,
                    )
                )
            continue
        races.append(_Race(row, start, row["id"] in with_results))

    choice = pick_view(
        now,
        [Race(r.row["season"], r.row["round"], r.start, r.has_results) for r in races],
    )
    by_key = {r.key: r for r in races}
    view_race = (
        by_key.get((choice.race.season, choice.race.round)) if choice.race else None
    )

    done = [r for r in races if _result_in(r, now)]
    if view_race is not None:
        season_no = view_race.row["season"]
    elif done:
        # The off-season stays on the finished season until the next one has
        # a result
        season_no = max(done, key=lambda r: r.start).row["season"]
    else:
        season_no = max((r.row["season"] for r in races), default=now.year)
    # Races without a start time count for the title maths (their results and
    # the points still to win) but never for a view
    season = _Season(rows, [*races, *untimed], season_no)
    after_round = max(
        (r.row["round"] for r in season.races if _result_in(r, now)), default=0
    )

    drivers, drivers_sprint_in = _table(season, "driver", after_round)
    teams, teams_sprint_in = _table(season, "constructor", after_round)
    # The refresh stores each kind on its own, so one can hold the next
    # round's sprint while the other doesn't. Its points count as still to win
    # for both until both hold it: one kind's points left run high, never low
    sprint_in = drivers_sprint_in and teams_sprint_in
    team_of = season.latest_team()
    counts = _podiums_and_poles(season, after_round)
    standings = tuple(
        Driver(
            code=_code(rows.drivers.get(did, {})),
            last=rows.drivers.get(did, {}).get("surname") or "",
            team=rows.constructors.get(team_of.get(did, -1), {}).get("name") or "",
            points=points,
            wins=wins,
            ref=rows.drivers.get(did, {}).get("ref") or "",
            team_id=rows.constructors.get(team_of.get(did, -1), {}).get("ref") or "",
            name=_full_name(rows.drivers.get(did, {})),
            podiums=None if counts is None else counts.get(did, (0, 0))[0],
            poles=None if counts is None else counts.get(did, (0, 0))[1],
        )
        for did, points, wins in drivers
    )
    constructors = tuple(
        Team(
            name=rows.constructors.get(cid, {}).get("name") or "",
            team_id=rows.constructors.get(cid, {}).get("ref") or "",
            points=points,
        )
        for cid, points, _ in teams
    )
    # Every race without a result stays here, even one behind a race that has
    # its result, or one taken as cancelled: the view moves on from it, but a
    # late result looks the same, so the title maths still counts it
    unrun = [r for r in season.races if not _result_in(r, now)]
    remaining = tuple(
        _race_info(rows, r, sprint_run=sprint_in and r.row["round"] == after_round + 1)
        for r in sorted(unrun, key=lambda r: r.row["round"])
    )

    def still_ahead(pool: Iterable[_Race]) -> list[_Race]:
        return sorted(
            (r for r in pool if not _result_in(r, now) and not _cancelled(r, now)),
            key=_race_order,
        )

    ahead = still_ahead(races)
    # A race with no start time is never a view's race, but after a race or in
    # the off-season it's the next one when it's the earliest ahead, placed by
    # its date
    untimed_ahead = still_ahead(untimed)
    if choice.view is View.RACE_WEEK and view_race is not None:
        next_race = next(
            (x for x in remaining if x.round == view_race.row["round"]), None
        )
        if next_race is None:
            next_race = _race_info(rows, view_race)
    elif choice.view is View.AFTER_RACE and view_race is not None:
        # The earliest race after this one, timed or not: an untimed race's
        # midday stand-in orders it by its date
        later = min(
            (r for r in (*ahead, *untimed_ahead) if r.start > view_race.start),
            key=_race_order,
            default=None,
        )
        next_race = _race_info(rows, later) if later else None
        if later is not None and later.row["season"] == season_no:
            next_race = next(
                (x for x in remaining if x.round == later.row["round"]), next_race
            )
    else:
        # The off-season's next race opens a later season: its earliest race,
        # timed or not
        opener = min(
            (*ahead, *(r for r in untimed_ahead if r.row["season"] > season_no)),
            key=_race_order,
            default=None,
        )
        next_race = _race_info(rows, opener) if opener else None

    last_year = None
    latest = None
    reigning = None
    last_race = None
    podium: tuple[PodiumPlace, ...] = ()
    if choice.view is View.OFF_SEASON:
        final = max(
            (r for r in season.races if _result_in(r, now)),
            key=lambda r: r.row["round"],
            default=None,
        )
        last_race = _race_info(rows, final) if final else None
    if choice.view is View.RACE_WEEK and view_race is not None:
        last_year = _last_year(rows, races, view_race)
        if not standings:
            reigning = _reigning(rows, season_no - 1)
    elif choice.view is View.AFTER_RACE and view_race is not None:
        race_results = [x for x in rows.results if x["race_id"] == view_race.row["id"]]
        podium = _podium(rows, race_results)
        if len(podium) < 3:
            raise ValueError(
                f"{view_race.key} has results but no full podium; the after-race "
                "view needs one"
            )
        scored: dict[str, float] = defaultdict(float)
        for x in race_results:
            scored[_code(rows.drivers.get(x["driver_id"], {}))] += float(
                x.get("points") or 0
            )
        winner_laps = next(
            (x.get("laps") for x in race_results if x.get("position") == 1), None
        )
        latest = LatestRace(
            race=_race_info(rows, view_race),
            podium=_placed(podium),
            points_this_round=dict(scored),
            climber=_climber(rows, race_results),
            retired=_retired(rows, race_results),
            laps=int(winner_laps) if winner_laps else None,
        )

    snapshot = Snapshot(
        season=season_no,
        after_round=after_round,
        rounds=sum(1 for r in rows.races if r["season"] == season_no),
        standings=standings,
        constructors=constructors,
        remaining=remaining,
        next_race=next_race,
        last_year=last_year,
        latest=latest,
        reigning=reigning,
        last_race=last_race,
    )
    return Moment(
        choice=choice,
        snapshot=snapshot,
        race_id=view_race.row["id"] if view_race else None,
        schedule=rows.schedules.get(view_race.key) if view_race else None,
        podium=podium,
        photo_round=view_race.row["round"] if view_race else after_round,
        points_by_ref={
            ref: points
            for did, points, _ in drivers
            if (ref := rows.drivers.get(did, {}).get("ref"))
        },
        table=(
            tuple(d.code for d in standings)
            if standings
            else _last_table(rows, season_no - 1)
        ),
    )


def _last_table(rows: Rows, season: int) -> tuple[str, ...]:
    """``season``'s drivers in its last stored table, by code in order, or
    none: the table the homepage shows in race week before the next season's
    first result."""
    table = [
        s for s in rows.standings if s["season"] == season and s["type"] == "driver"
    ]
    if not table:
        return ()
    last = max(s["round"] for s in table)
    return tuple(
        _code(rows.drivers.get(s["entity_id"], {}))
        for s in sorted(
            (s for s in table if s["round"] == last), key=lambda s: s["position"]
        )
    )


def _last_year(rows: Rows, races: Sequence[_Race], race: _Race) -> LastYear | None:
    """Last season's race at this weekend's circuit: its podium and who started
    from pole (grid 1), or None when the data hasn't all of it."""
    circuit = race.row.get("circuit_id")
    before = next(
        (
            r
            for r in races
            if r.row["season"] == race.row["season"] - 1
            and circuit is not None
            and r.row.get("circuit_id") == circuit
            and r.has_results
        ),
        None,
    )
    if before is None:
        return None
    results = [x for x in rows.results if x["race_id"] == before.row["id"]]
    try:
        podium = _podium(rows, results)
    except ValueError:
        return None
    if len(podium) < 3:
        return None
    pole = next((x for x in results if x.get("grid") == 1), None)
    pole_name = rows.drivers.get(pole["driver_id"], {}).get("surname") if pole else None
    return LastYear(
        year=before.row["season"],
        round=before.row["round"],
        podium=_placed(podium),
        pole=pole_name or None,
    )


def _reigning(rows: Rows, season: int) -> Reigning | None:
    """Last season's champions: P1 of each table after its last stored round.

    None unless the season has results and both tables reach its last round on
    the calendar: standings that stop before the finale could name the wrong
    champion, and the last round with results can't stand in for the finale,
    since a refresh that failed outright leaves the finale with none. A finale
    on the calendar that was never run names none, which claims less. None
    too when that stored round is a sprint weekend and the table's wins fall
    short of the season's rounds up to it, with results or not (a round whose
    results are missing would otherwise hide the gap): stored after the
    sprint, it lacks the Grand Prix. Seasons further back load only each
    table's top row, whose wins alone fall short, so a sprint finale there
    names none. Standings stored after the sprint of a round with no results
    yet can't be told apart.
    """
    round_of = {r["id"]: r["round"] for r in rows.races if r["season"] == season}
    if not any(x["race_id"] in round_of for x in rows.results):
        return None
    finale = max(round_of.values())

    def champion(kind: str) -> dict | None:
        rows_ = [
            s for s in rows.standings if s["season"] == season and s["type"] == kind
        ]
        if not rows_:
            return None
        last = max(s["round"] for s in rows_)
        if last < finale:
            return None
        table = [s for s in rows_ if s["round"] == last]
        grands_prix = sum(1 for r in round_of.values() if r <= last)
        if _sprint_weekend(rows, season, last) and _wins(table) < grands_prix:
            return None
        return next((s for s in table if s["position"] == 1), None)

    driver_row, team_row = champion("driver"), champion("constructor")
    if driver_row is None or team_row is None:
        return None
    driver = rows.drivers.get(driver_row["entity_id"], {})
    team = rows.constructors.get(team_row["entity_id"], {})
    return Reigning(
        season=season,
        champion=Driver(
            code=_code(driver),
            last=driver.get("surname") or "",
            team="",
            points=float(driver_row["points"] or 0),
            wins=int(driver_row.get("wins") or 0),
        ),
        team=Team(
            name=team.get("name") or "",
            team_id=team.get("ref") or "",
            points=float(team_row["points"] or 0),
        ),
    )
