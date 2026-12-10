"""The briefing endpoint's answer (plan U4): the view's header, the engineer's
lines and chips from part 2, and the picture's data, with times in the
reader's zone, except a finished race's day: the day it ran at its circuit, as
every other page gives it.

Pure: the clock, the photo links and the title fight come in as arguments, so
the e2e fixtures come out the same on every run.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Mapping, Sequence
from datetime import UTC, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.briefing.clock import View, next_session_change, session_states
from app.briefing.lines import INTRO, RaceInfo, build_briefing, day, reader_zone, when
from app.briefing.snapshot import Moment
from app.race_days import CIRCUIT_ZONES

logger = logging.getLogger(__name__)

SESSION_LABELS = {
    "practice_1": "Practice 1",
    "practice_2": "Practice 2",
    "practice_3": "Practice 3",
    "sprint_qualifying": "Sprint qualifying",
    "sprint": "Sprint",
    "qualifying": "Qualifying",
    "race": "Race",
}


class _Out(BaseModel):
    """camelCase out, like the frontend's types."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Face(_Out):
    code: str
    headshot_url: str | None  # None: the page shows the code
    team_id: str | None  # the tile's team colour; None: a plain tile


class BriefingLine(_Out):
    tag: str
    call: str  # at most 52 characters
    detail: str  # no length cap: the page wraps it
    drivers: list[Face]
    icon: str | None
    team_id: str | None


class SessionSlot(_Out):
    name: str
    label: str
    date: str  # YYYY-MM-DD, as the session times file has it
    start: str | None  # UTC; None when the file has a date but no time
    start_text: str | None  # "Sat 28 Nov, 10:00 am PST" in the reader's zone
    state: Literal["done", "live", "next", "later"]


class SessionsPicture(_Out):
    kind: Literal["sessions"] = "sessions"
    title: str
    circuit: str  # "Lusail International Circuit": the page draws its outline
    race_start: str
    race_start_text: str
    sessions: list[SessionSlot]


class PodiumSlot(_Out):
    position: int
    code: str
    driver_ref: str
    name: str
    team: str
    team_id: str
    grid: int  # 0: the pit lane
    headshot_url: str | None


class PodiumPicture(_Out):
    kind: Literal["podium"] = "podium"
    title: str
    race_id: int
    podium: list[PodiumSlot]


class TitleFightDriver(_Out):
    driver_ref: str
    code: str | None = None  # "ANT", for the end label; None: not in the standings
    surname: str
    # "Andrea Kimi Antonelli", for the off-season's final table; None: not in
    # the standings
    name: str | None = None
    constructor_ref: str | None
    rounds: list[int]
    points: list[float]
    # His season so far, for the champion's hero: Grand Prix wins, podiums and
    # starts from pole (grid 1). None: not in the standings, or (podiums and
    # poles) a round so far has no results to count
    wins: int | None = None
    podiums: int | None = None
    poles: int | None = None


class TitleFightPicture(_Out):
    kind: Literal["title_fight"] = "title_fight"
    title: str
    season: int
    after_round: int
    drivers: list[TitleFightDriver]


Picture = Annotated[
    SessionsPicture | PodiumPicture | TitleFightPicture, Field(discriminator="kind")
]


class BriefingPage(_Out):
    view: Literal["race_week", "after_race", "off_season"]
    phase: Literal["countdown", "under_way", "results_soon"] | None
    zone: str
    eyebrow: str
    title: str
    meta: str
    intro: str
    lines: list[BriefingLine]
    # Every driver in the drivers' table the page shows, in its order, with
    # his photo: a face on each row, not only where a line names him
    faces: list[Face]
    chips: list[str]
    picture: Picture
    # The constructors' title winner's team id once it's decided: the table's
    # CHAMPION badge in every view, the after-race one with no TEAMS line
    teams_champion: str | None = None
    # The next instant the clock alone changes this page: refetch then. None
    # when only new data can change it
    valid_until: str | None
    generated_at: str


def iso(instant: datetime) -> str:
    return instant.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _ends_on_standings(
    fight: Sequence[TitleFightDriver], points_by_ref: Mapping[str, float]
) -> bool:
    """Whether each driver's last point is his championship total. Summed
    Grand Prix points alone fall short by the sprints."""
    for driver in fight:
        total = points_by_ref.get(driver.driver_ref)
        if not driver.points or total is None or abs(driver.points[-1] - total) > 1e-6:
            return False
    return True


def _in(race: RaceInfo) -> str:
    return f"in {race.locality}" if race.locality else f"at the {race.name}"


def circuit_day(race: RaceInfo) -> str:
    """'Sat 21 Nov': the day a race ran at its circuit, as the races list, race
    and driver pages give it (app/race_days.py), whatever the reader's zone. A
    circuit not yet in CIRCUIT_ZONES gives the UTC day, as its pages do."""
    zone = CIRCUIT_ZONES.get(race.circuit_ref)
    return day(race.start, ZoneInfo(zone) if zone else UTC)


def briefing_page(
    moment: Moment,
    now: datetime,
    zone: str | None,
    headshot: Callable[[str], str | None],
    title_fight: Callable[[int], Sequence[TitleFightDriver]],
) -> BriefingPage:
    """The page for ``moment`` at ``now`` in the reader's ``zone``.

    ``headshot`` gives a driver code's photo link (or None); ``title_fight``
    gives a season's points round by round for the off-season picture.
    Raises ValueError when part 2 refuses the snapshot for the view.
    """
    choice, snap = moment.choice, moment.snapshot
    briefing = build_briefing(choice.view, snap, zone)
    tz = reader_zone(zone)
    rounds = f"ROUND {{}} OF {snap.rounds}"
    valid_until = choice.valid_until

    if choice.view is View.RACE_WEEK:
        race = snap.next_race
        if race is None:
            raise ValueError("race week needs the race ahead")
        sched = moment.schedule
        slots: list[SessionSlot] = []
        if sched is not None:
            # race.sessions are the file's sessions in the same order
            states = session_states(now, race.sessions)
            for file_session, (_, state) in zip(sched.sessions, states, strict=True):
                start = file_session.start
                slots.append(
                    SessionSlot(
                        name=file_session.name,
                        label=SESSION_LABELS.get(file_session.name, file_session.name),
                        date=file_session.date.isoformat(),
                        start=iso(start) if start else None,
                        start_text=when(start, tz) if start else None,
                        state=state.value,
                    )
                )
            change = next_session_change(now, race.sessions)
            if change is not None and (valid_until is None or change < valid_until):
                valid_until = change
        eyebrow = f"RACE WEEK · {rounds.format(race.round)}"
        title = race.name
        meta = " · ".join(
            p for p in (race.circuit, f"Lights out {when(race.start, tz)}") if p
        )
        picture: SessionsPicture | PodiumPicture | TitleFightPicture = SessionsPicture(
            title=f"NEXT RACE · {rounds.format(race.round)}",
            circuit=race.circuit,
            race_start=iso(race.start),
            race_start_text=when(race.start, tz),
            sessions=slots,
        )
    elif choice.view is View.AFTER_RACE:
        latest = snap.latest
        if latest is None or moment.race_id is None or not moment.podium:
            raise ValueError("the after-race view needs its race and podium")
        race = latest.race
        winner = latest.podium[0]
        eyebrow = f"AFTER THE RACE · {rounds.format(race.round)}"
        title = f"{winner.last} wins {_in(race)}"
        meta = " · ".join(p for p in (race.name, race.circuit, circuit_day(race)) if p)
        picture = PodiumPicture(
            title=f"LAST RACE · {rounds.format(race.round)}",
            race_id=moment.race_id,
            podium=[
                PodiumSlot(
                    position=p.position,
                    code=p.code,
                    driver_ref=p.driver_ref,
                    name=p.name,
                    team=p.team,
                    team_id=p.team_id,
                    grid=p.grid,
                    headshot_url=headshot(p.code),
                )
                for p in moment.podium
            ],
        )
    else:
        eyebrow = "OFF-SEASON"
        title = f"The {snap.season} season"
        if not snap.after_round:
            meta = f"No {snap.season} race has a result yet"
        elif snap.remaining:
            # A race without a result still counts: not final yet
            meta = f"Standings after round {snap.after_round} of {snap.rounds}"
        else:
            meta = f"Final standings after round {snap.after_round} of {snap.rounds}"
        # Each line's code, full name and season counts from the standings,
        # None off them
        by_ref = {d.ref: d for d in snap.standings if d.ref}
        off_table = dict.fromkeys(("code", "name", "wins", "podiums", "poles"))
        fight = []
        for d in title_fight(snap.season):
            row = by_ref.get(d.driver_ref)
            update = (
                {
                    "code": row.code,
                    "name": row.name or None,
                    "wins": row.wins,
                    "podiums": row.podiums,
                    "poles": row.poles,
                }
                if row
                else {}
            )
            fight.append(d.model_copy(update={**off_table, **update}))
        # The standings' order (ties broken on wins), since the final table reads
        # its positions off this list; a driver off them goes last
        place = {d.ref: i for i, d in enumerate(snap.standings) if d.ref}
        fight.sort(key=lambda d: place.get(d.driver_ref, len(place)))
        if not _ends_on_standings(fight, moment.points_by_ref):
            # A chart that contradicts the lines is worse than none
            logger.warning(
                "The %s title fight doesn't end on the standings totals; the "
                "picture is sent without it",
                snap.season,
            )
            fight = []
        picture = TitleFightPicture(
            title="THE TITLE FIGHT, ROUND BY ROUND",
            season=snap.season,
            after_round=snap.after_round,
            drivers=fight,
        )

    # A face takes its driver's team now, or on the podium he's in
    team_of = {d.code: d.team_id for d in snap.standings if d.team_id}
    team_of.update({p.code: p.team_id for p in moment.podium if p.team_id})
    return BriefingPage(
        view=choice.view.value,
        phase=choice.phase.value if choice.phase else None,
        zone=briefing.zone,
        eyebrow=eyebrow,
        title=title,
        meta=meta,
        intro=INTRO,
        lines=[
            BriefingLine(
                tag=line.tag,
                call=line.call,
                detail=line.detail,
                drivers=[
                    Face(code=c, headshot_url=headshot(c), team_id=team_of.get(c))
                    for c in line.drivers
                ],
                icon=line.icon,
                team_id=line.team_id,
            )
            for line in briefing.lines
        ],
        faces=[
            Face(code=c, headshot_url=headshot(c), team_id=team_of.get(c))
            for c in moment.table
        ],
        chips=list(briefing.chips),
        picture=picture,
        teams_champion=briefing.teams_champion,
        valid_until=iso(valid_until) if valid_until else None,
        generated_at=iso(now),
    )
