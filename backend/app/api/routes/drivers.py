"""Drivers router — driver profiles and paginated race results."""

import logging
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from supabase import Client

from app.briefing.title import Standing, points_left, title_decided
from app.db.supabase import fetch_all, get_supabase
from app.race_days import local_date
from app.schedule import RoundSchedule, load_schedule

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/drivers", tags=["drivers"])


# ---------------------------------------------------------------------------
# Dependency
# ---------------------------------------------------------------------------


def get_db() -> Client:
    """Return the Supabase singleton client."""
    return get_supabase()


DB = Annotated[Client, Depends(get_db)]


# ---------------------------------------------------------------------------
# Response models
# ---------------------------------------------------------------------------


class CareerStats(BaseModel):
    races: int
    wins: int
    podiums: int
    poles: int
    points: float
    championships: int


class SeasonStat(BaseModel):
    season: int
    points: float
    wins: int
    races: int


class ConstructorBrief(BaseModel):
    id: int
    ref: str
    name: str
    nationality: str | None = None


class DriverProfile(BaseModel):
    id: int
    ref: str
    number: str | None = None
    code: str | None = None
    forename: str
    surname: str
    dob: str | None = None
    nationality: str | None = None
    url: str | None = None
    current_constructor: ConstructorBrief | None = None
    career_stats: CareerStats
    career_seasons: list[SeasonStat] = []


class RaceResultEntry(BaseModel):
    race_id: int
    race_name: str
    season: int
    round: int
    date: str | None = None
    # The day at the circuit: ``date`` is the UTC day, a Sunday for Las Vegas's
    # Saturday night race (app/race_days.py)
    local_date: str | None = None
    constructor_name: str | None = None
    grid: int | None = None
    position: int | None = None
    position_text: str | None = None
    points: float | None = None
    laps: int | None = None
    status: str | None = None
    time_millis: int | None = None
    fastest_lap_rank: int | None = None


class PaginatedDriverResults(BaseModel):
    total: int
    limit: int
    offset: int
    results: list[RaceResultEntry]


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _season_schedule(season: int) -> list[RoundSchedule]:
    """The season's schedule file, or [] when there's none or it can't be read."""
    try:
        return load_schedule(season)
    except (OSError, ValueError, KeyError, TypeError):
        logger.warning("Schedule file for %s unreadable", season, exc_info=True)
        return []


def _won_title(
    driver_id: int,
    top_two: list[dict],
    rounds: list[int],
    schedule: Sequence[RoundSchedule],
    latest_raced: bool,
    past_season: bool,
) -> bool:
    """Whether one season's title is his.

    He must lead the season's latest stored standings. A past season is then his,
    as the chat's driver docs count it. One still running is his once it's over
    (its schedule file lists that round and none after it), or once his lead is
    bigger than the points still on offer (brief 001's title maths,
    app/briefing/title.py, with today's points: 25 a race, 8 a sprint).

    Args:
        driver_id:    The driver.
        top_two:      The season's P1 and P2 driver standings rows, every round
                      stored.
        rounds:       The season's rounds in the races table, run or not.
        schedule:     The season's schedule file (app/data/schedule), or []: its
                      rounds count as still to come too, and it marks sprints.
        latest_raced: Whether the latest standings round includes its Grand
                      Prix. Standings stored after a round's sprint and before
                      its Grand Prix carry that round's number.
        past_season:  Whether the season is before this year's.
    """
    if not top_two:
        return False
    latest = max(row["round"] for row in top_two)
    at_latest = sorted(
        (row for row in top_two if row["round"] == latest),
        key=lambda row: row["position"],
    )
    leader = at_latest[0]
    if leader["position"] != 1 or leader["entity_id"] != driver_id:
        return False
    if past_season:
        return True
    left_rounds = {rnd for rnd in rounds if rnd > latest}
    left_rounds |= {r.round for r in schedule if r.round > latest}
    if not latest_raced:
        left_rounds.add(latest)  # its sprint's points are in, its Grand Prix's not
    if not left_rounds:
        # Over only on evidence: a races table holding just the rounds run so
        # far can't tell, a schedule file that lists this round can
        return any(r.round == latest for r in schedule)
    if len(at_latest) < 2:
        # No second place stored (a partial seed): the lead isn't known
        return False
    # A round the schedule doesn't mark as a sprint-free weekend counts as a
    # sprint one, so a title may show a round late, never early
    flat = {r.round for r in schedule if not r.sprint}
    sprints_left = sum(1 for rnd in left_rounds if rnd != latest and rnd not in flat)
    return title_decided(
        [Standing(str(row["entity_id"]), float(row["points"])) for row in at_latest],
        points_left("driver", len(left_rounds), sprints_left),
    )


def _grand_prix_in(
    db: Client, season: int, latest: int, race_ids: dict[int, int]
) -> bool:
    """Whether the season's standings after round ``latest`` include its Grand
    Prix, as the standings route checks it: its result is stored, and the
    standings' wins (Jolpica counts Grand Prix wins only) add up to every Grand
    Prix with a result so far. Standings stored after a sprint fall one short.

    Args:
        db:       Supabase client.
        season:   The season.
        latest:   Its latest standings round.
        race_ids: {round: race id} from the races table.
    """
    if latest not in race_ids:
        return False
    run_ids = [race_id for rnd, race_id in race_ids.items() if rnd <= latest]
    with_results = {
        row["race_id"]
        for row in fetch_all(
            lambda: db.table("race_results")
            .select("id, race_id")
            .in_("race_id", run_ids)
            .order("id")
        )
    }
    if race_ids[latest] not in with_results:
        return False
    wins = fetch_all(
        lambda: db.table("standings")
        .select("id, wins")
        .eq("type", "driver")
        .eq("season", season)
        .eq("round", latest)
        .order("id")
    )
    return sum(row.get("wins") or 0 for row in wins) >= len(with_results)


def _compute_career_stats(
    db: Client, driver_id: int
) -> tuple[CareerStats, list[SeasonStat]]:
    """Aggregate career stats and per-season breakdown for a driver.

    Fetches race_results once (with the race's season and round) for races,
    wins and podiums, and the driver's standings rows for each season's points
    (sprints included). Returns career totals and a chronological per-season
    summary.

    Args:
        db:        Supabase client.
        driver_id: Primary key of the driver.

    Returns:
        Tuple of (CareerStats, list[SeasonStat]) sorted by season ascending.
    """
    # Single query — join races to get season for per-season breakdown
    results = (
        db.table("race_results")
        .select("position, points, races(season, round)")
        .eq("driver_id", driver_id)
        .execute()
    )
    rows = results.data or []

    total_races = 0
    wins = 0
    podiums = 0

    # Per-season accumulators: {season: {points, wins, races}}
    season_agg: dict[int, dict[str, float | int]] = {}

    for r in rows:
        pos = r.get("position")
        pts = float(r["points"]) if r.get("points") is not None else 0.0
        season = (r.get("races") or {}).get("season")

        total_races += 1
        if pos == 1:
            wins += 1
        if pos in (1, 2, 3):
            podiums += 1

        if season is not None:
            if season not in season_agg:
                season_agg[season] = {"points": 0.0, "wins": 0, "races": 0}
            season_agg[season]["races"] = int(season_agg[season]["races"]) + 1
            season_agg[season]["points"] = float(season_agg[season]["points"]) + pts
            if pos == 1:
                season_agg[season]["wins"] = int(season_agg[season]["wins"]) + 1

    # race_results hold Grand Prix points only, so a season with sprints came up
    # short (Antonelli's 2026 read 371 where the standings say 402). A season's
    # points come from the driver's latest standings in it, sprints included,
    # plus any Grand Prix points from later rounds (standings stored before the
    # latest results); race_results alone for a season with no stored standings.
    standings_rows = (
        db.table("standings")
        .select("season, round, points")
        .eq("entity_id", driver_id)
        .eq("type", "driver")
        .execute()
    )
    latest_standing: dict[int, tuple[int, float]] = {}
    for row in standings_rows.data or []:
        s, rnd = row.get("season"), row.get("round")
        if s is None or rnd is None or row.get("points") is None:
            continue
        if s not in latest_standing or rnd > latest_standing[s][0]:
            latest_standing[s] = (rnd, float(row["points"]))
    for season, agg in season_agg.items():
        if season not in latest_standing:
            continue
        standing_round, standing_points = latest_standing[season]
        later = sum(
            float(r["points"])
            for r in rows
            if r.get("points") is not None
            and (r.get("races") or {}).get("season") == season
            and ((r.get("races") or {}).get("round") or 0) > standing_round
        )
        agg["points"] = standing_points + later
    # A row with no season can't be matched to standings; it keeps its own points.
    no_season_points = sum(
        float(r["points"])
        for r in rows
        if r.get("points") is not None and (r.get("races") or {}).get("season") is None
    )
    total_points = no_season_points + sum(
        float(d["points"]) for d in season_agg.values()
    )

    career_seasons = [
        SeasonStat(
            season=s,
            points=round(float(d["points"]), 1),
            wins=int(d["wins"]),
            races=int(d["races"]),
        )
        for s, d in sorted(season_agg.items())
    ]

    # Poles come from qualifying_results where position = 1
    poles_result = (
        db.table("qualifying_results")
        .select("id", count="exact")
        .eq("driver_id", driver_id)
        .eq("position", 1)
        .execute()
    )
    poles = poles_result.count or 0

    # Championships: a season counts once it's over, or once his lead can't be
    # caught. Leading a season in progress isn't a title yet.
    led = fetch_all(
        lambda: db.table("standings")
        .select("season")
        .eq("entity_id", driver_id)
        .eq("type", "driver")
        .eq("position", 1)
        .order("id")
    )
    seasons = sorted({row["season"] for row in led})
    championships = 0
    if seasons:
        top_two = fetch_all(
            lambda: db.table("standings")
            .select("season, round, entity_id, position, points")
            .eq("type", "driver")
            .in_("season", seasons)
            .in_("position", [1, 2])
            .order("id")
        )
        races = fetch_all(
            lambda: db.table("races")
            .select("id, season, round")
            .in_("season", seasons)
            .order("id")
        )
        this_year = datetime.now(UTC).year
        for season in seasons:
            season_top = [row for row in top_two if row["season"] == season]
            race_ids = {
                row["round"]: row["id"] for row in races if row["season"] == season
            }
            past = season < this_year
            raced = (
                past
                or not season_top
                or _grand_prix_in(
                    db, season, max(row["round"] for row in season_top), race_ids
                )
            )
            if _won_title(
                driver_id,
                season_top,
                sorted(race_ids),
                [] if past else _season_schedule(season),
                raced,
                past,
            ):
                championships += 1

    career_stats = CareerStats(
        races=total_races,
        wins=wins,
        podiums=podiums,
        poles=poles,
        points=total_points,
        championships=championships,
    )
    return career_stats, career_seasons


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@router.get("/{driver_ref}", response_model=DriverProfile)
def get_driver(driver_ref: str, db: DB) -> DriverProfile:
    """Return a driver's profile with aggregated career statistics.

    The ``current_constructor`` is determined by the constructor in the
    driver's most recent race result row.

    Args:
        driver_ref: URL-slug reference for the driver (e.g. ``"verstappen"``).
        db:         Injected Supabase client.

    Raises:
        HTTPException: 404 when no driver with that ref exists.
    """
    driver_result = (
        db.table("drivers").select("*").eq("ref", driver_ref).limit(1).execute()
    )
    drivers = driver_result.data or []
    if not drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver_ref}' not found")

    driver_row = drivers[0]
    driver_id = driver_row["id"]

    # Current constructor: constructor from latest race result
    latest_result = (
        db.table("race_results")
        .select("constructors(id, ref, name, nationality), races(season, round)")
        .eq("driver_id", driver_id)
        .order("race_id", desc=True)
        .limit(1)
        .execute()
    )
    current_constructor: ConstructorBrief | None = None
    if latest_result.data:
        c = latest_result.data[0].get("constructors")
        if c and c.get("id"):
            current_constructor = ConstructorBrief(
                id=c["id"],
                ref=c["ref"],
                name=c["name"],
                nationality=c.get("nationality"),
            )

    career_stats, career_seasons = _compute_career_stats(db, driver_id)

    raw_number = driver_row.get("number")
    return DriverProfile(
        id=driver_row["id"],
        ref=driver_row["ref"],
        number=str(raw_number) if raw_number is not None else None,
        code=driver_row.get("code"),
        forename=driver_row["forename"],
        surname=driver_row["surname"],
        dob=driver_row.get("dob"),
        nationality=driver_row.get("nationality"),
        url=driver_row.get("url"),
        current_constructor=current_constructor,
        career_stats=career_stats,
        career_seasons=career_seasons,
    )


@router.get("/{driver_ref}/results", response_model=PaginatedDriverResults)
def get_driver_results(
    driver_ref: str,
    db: DB,
    season: Annotated[int | None, Query(ge=1950, le=2100)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PaginatedDriverResults:
    """Return paginated race results for a driver, optionally filtered by season.

    Args:
        driver_ref: URL-slug reference for the driver (e.g. ``"hamilton"``).
        db:         Injected Supabase client.
        season:     Optional season filter (e.g. ``2024``).
        limit:      Maximum number of results to return (default 50, max 200).
        offset:     Number of results to skip for pagination (default 0).

    Raises:
        HTTPException: 404 when the driver does not exist.
    """
    driver_result = (
        db.table("drivers").select("id").eq("ref", driver_ref).limit(1).execute()
    )
    drivers = driver_result.data or []
    if not drivers:
        raise HTTPException(status_code=404, detail=f"Driver '{driver_ref}' not found")
    driver_id = drivers[0]["id"]

    # Fetch race results joined with races and constructors.
    # When a season filter is requested we must fetch all rows for the driver
    # and filter in Python, because supabase-py does not expose PostgREST
    # nested-resource filter syntax (e.g. `races.season=eq.2024`) cleanly.
    # For the unfiltered case we use DB-level pagination for efficiency.
    base_query = (
        db.table("race_results")
        .select(
            "race_id, grid, position, position_text, points, laps, status, "
            "time_millis, fastest_lap_rank, "
            "races(id, name, season, round, date, time, circuits(ref)), "
            "constructors(name)"
        )
        .eq("driver_id", driver_id)
        .order("race_id", desc=True)
    )

    if season is not None:
        # Fetch everything and filter/paginate in Python
        all_result = base_query.execute()
        all_rows = [
            r
            for r in (all_result.data or [])
            if (r.get("races") or {}).get("season") == season
        ]
        total = len(all_rows)
        rows = all_rows[offset : offset + limit]
    else:
        # DB-level pagination; count separately
        count_result = (
            db.table("race_results")
            .select("race_id", count="exact")
            .eq("driver_id", driver_id)
            .execute()
        )
        total = count_result.count or 0
        paged_result = base_query.range(offset, offset + limit - 1).execute()
        rows = paged_result.data or []

    entries: list[RaceResultEntry] = []
    for row in rows:
        race = row.get("races") or {}
        constructor = row.get("constructors") or {}
        entries.append(
            RaceResultEntry(
                race_id=row["race_id"],
                race_name=race.get("name", ""),
                season=race.get("season", 0),
                round=race.get("round", 0),
                date=race.get("date"),
                local_date=local_date(
                    race.get("season", 0),
                    race.get("round", 0),
                    race.get("date"),
                    race.get("time"),
                    (race.get("circuits") or {}).get("ref"),
                ),
                constructor_name=constructor.get("name"),
                grid=row.get("grid"),
                position=row.get("position"),
                position_text=row.get("position_text"),
                points=float(row["points"]) if row.get("points") is not None else None,
                laps=row.get("laps"),
                status=row.get("status"),
                time_millis=row.get("time_millis"),
                fastest_lap_rank=row.get("fastest_lap_rank"),
            )
        )

    return PaginatedDriverResults(
        total=total,
        limit=limit,
        offset=offset,
        results=entries,
    )
