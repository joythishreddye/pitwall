"""The race calendar the chat's prompt carries.

The site's suggested questions ask "When does the race start?", "When's the
next race?" and "When does {next season} start?", and nothing else gives the
chat a date: the knowledge base has race reports only for races already run.

The note names the last race, the current or next weekend with each of its
sessions (a weekend stays current until 2 h 30 after its race starts, when
the briefing's race week leaves RACE UNDER WAY), the race after it, and next
season's first race when the data has it. Weekends go in race order, as the
briefing's clock orders them.

The session times come from the schedule files the code ships with
(app/schedule.py), and each session is tagged by the briefing's clock
rules (app/briefing/clock.py, session_states), written for the homepage.
A session with no time gets no tag: the clock places it only by its order in
the weekend, not by its day. No database read: the note costs no wait and
can't fail with the database.

Times are UTC. A time that falls on another day at the circuit (Las Vegas's
Saturday night race is a UTC Sunday) also gives the circuit's day and time, so
the note agrees with the race docs, which give the day at the circuit
(app/race_days.py). When the reader's browser sends its time zone, each time
also gives the reader's own day and time, so "When does the race start?" can be
answered in the reader's time (a Pacific reader's Qatar race is Sunday 08:00,
a Tokyo reader's is Monday 01:00).
"""

from __future__ import annotations

import logging
import re
from collections.abc import Sequence
from datetime import UTC, date, datetime, time
from functools import cache
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.briefing.clock import RACE_UNDER_WAY_FOR, SessionState, session_states
from app.briefing.clock import Session as ClockSession
from app.race_days import CIRCUIT_ZONES
from app.schedule import DATA_DIR, RoundSchedule, Session, load_schedule

logger = logging.getLogger(__name__)

_SESSION_NAMES = {
    "practice_1": "Practice 1",
    "practice_2": "Practice 2",
    "practice_3": "Practice 3",
    "sprint_qualifying": "Sprint qualifying",
    "sprint": "Sprint",
    "qualifying": "Qualifying",
    "race": "Race",
}
_STATE_WORDS = {
    SessionState.DONE: " (done)",
    SessionState.LIVE: " (on now)",
    SessionState.NEXT: " (next)",
    SessionState.LATER: "",
}


# An IANA name as browsers give it ("America/Los_Angeles", "Etc/GMT+5");
# anything else is dropped before ZoneInfo reads a file for it
_ZONE_NAME = re.compile(r"[A-Za-z][A-Za-z0-9_+-]*(?:/[A-Za-z0-9_+-]+){0,2}")


def reader_zone(name: object) -> ZoneInfo | None:
    """The reader's time zone from the name their browser sent.

    None when there's no name, it isn't an IANA name the zone data has, or
    it's UTC itself (the note gives UTC anyway). Never raises: a browser that
    sends something odd gets the note in UTC, not an error.
    """
    if not isinstance(name, str) or len(name) > 64 or not _ZONE_NAME.fullmatch(name):
        return None
    try:
        zone = ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        # OSError: a folder of zones ("America") is no zone
        return None
    return None if zone.key in ("UTC", "Etc/UTC") else zone


def _day(day: date) -> str:
    return f"{day:%a} {day.day} {day:%b %Y}"


def _local(moment: datetime, reader: ZoneInfo) -> str:
    """``moment`` on the reader's clock, its day included: the day can differ
    from UTC's, and each moment gets its own offset (summer time changes)."""
    local = moment.astimezone(reader)
    return f"{_day(local.date())}, {local:%H:%M} {local.tzname()}"


def _when(session: Session, circuit_ref: str, reader: ZoneInfo | None = None) -> str:
    if session.start is None:
        return f"{_day(session.date)}, time not set"
    utc = session.start.astimezone(UTC)
    when = f"{_day(utc.date())}, {utc:%H:%M} UTC"
    zone = CIRCUIT_ZONES.get(circuit_ref)
    if zone is not None:
        local = utc.astimezone(ZoneInfo(zone))
        if local.date() != utc.date():
            when = f"{when} ({_day(local.date())}, {local:%H:%M} at the circuit)"
    if reader is None:
        return when
    return f"{when} (reader's time: {_local(utc, reader)})"


def _race_start(weekend: RoundSchedule) -> datetime:
    """The race's start; a race with no time counts from its day's start."""
    race = weekend.race
    return race.start or datetime.combine(race.date, time.min, tzinfo=UTC)


def _race_over(weekend: RoundSchedule, now: datetime) -> bool:
    """True once the briefing's race week leaves RACE UNDER WAY, 2 h 30 after
    the start (a race with no time: once its day has passed in UTC)."""
    race = weekend.race
    if race.start is None:
        return race.date < now.date()
    return now >= race.start + RACE_UNDER_WAY_FOR


def calendar_note(
    now: datetime,
    rounds: Sequence[RoundSchedule],
    reader: ZoneInfo | None = None,
) -> str | None:
    """The calendar lines at ``now`` (timezone-aware) for ``rounds``, any
    seasons in any order, or None when there are no rounds. With ``reader``,
    each time also gives the reader's own day and time."""
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("now must be timezone-aware")
    now = now.astimezone(UTC)
    # By race start, as the briefing's clock orders races (a round postponed
    # past the next one keeps its number)
    ordered = sorted(rounds, key=lambda r: (_race_start(r), r.season, r.round))
    if not ordered:
        return None
    per_season: dict[int, int] = {}
    for weekend in ordered:
        per_season[weekend.season] = per_season.get(weekend.season, 0) + 1

    def title(weekend: RoundSchedule) -> str:
        count = per_season[weekend.season]
        return (
            f"{weekend.race_name} ({weekend.season}, round {weekend.round} of {count})"
        )

    if reader is None:
        lines = [f"Now: {_day(now.date())}, {now:%H:%M} UTC. All times are UTC."]
    else:
        lines = [
            f"Now: {_day(now.date())}, {now:%H:%M} UTC ({_local(now, reader)} "
            f"where the reader is, time zone {reader.key}). All times are UTC, "
            "each followed by the reader's own day and time: give the reader's "
            "time first, with UTC after it."
        ]
    over = [r for r in ordered if _race_over(r, now)]
    ahead = [r for r in ordered if not _race_over(r, now)]
    if over:
        last = over[-1]
        lines.append(
            f"Last race: {title(last)}, {_when(last.race, last.circuit_ref, reader)}."
        )
    if not ahead:
        lines.append("No later race is in PitWall's schedule yet.")
        return "\n".join(lines)

    weekend = ahead[0]
    states = session_states(
        now, [ClockSession(s.name, s.start) for s in weekend.sessions]
    )
    # A session with no time gets no tag: the clock can't place it in its day
    started = any(
        state in (SessionState.DONE, SessionState.LIVE)
        if session.start is not None
        else session.date < now.date()
        for session, (_clock, state) in zip(weekend.sessions, states, strict=True)
    )
    sprint = ", a sprint weekend" if weekend.sprint else ""
    lines.append(
        f"{'This' if started else 'Next'} race weekend: {title(weekend)}{sprint}:"
    )
    for session, (_clock, state) in zip(weekend.sessions, states, strict=True):
        name = _SESSION_NAMES.get(session.name, session.name)
        tag = _STATE_WORDS[state] if session.start is not None else ""
        lines.append(f"- {name}: {_when(session, weekend.circuit_ref, reader)}{tag}")
    if len(ahead) > 1:
        after = ahead[1]
        lines.append(
            f"After that: {title(after)}, "
            f"race {_when(after.race, after.circuit_ref, reader)}."
        )
    else:
        lines.append("No race after it is in PitWall's schedule yet.")
    # "When does {next season} start?" can come mid-season too
    opener = next((r for r in ahead[2:] if r.season > weekend.season), None)
    if opener is not None and ahead[1].season == weekend.season:
        lines.append(
            f"Next season's first race: {title(opener)}, "
            f"race {_when(opener.race, opener.circuit_ref, reader)}."
        )
    return "\n".join(lines)


# "last year's", and typed without its apostrophe, "last years". "The last year Ferrari
# won" is another year, and so may be "Hamilton's last year at Mercedes"; "the last
# year's champion" and "who's last year's champion" aren't
_LAST_YEAR = re.compile(
    r"(?P<whose>\b(?:the|his|her|their|(?!(?:who|what|when|where|how|that|it)\b)\w+['\u2019]s)"
    r"\s+(?!last\s+year['\u2019]s\b))?\blast\s+years?\b",
    re.IGNORECASE,
)


def last_year_note(question: str, today: date) -> str | None:
    """Which year "last year" is, for a question that says it; None for any other.

    The prompt has today's date, and the model still answered "Who won last year's
    championship?" from the standings beside it, this year's. The line says what the
    calendar says and nothing of what the reader means.
    """
    if all(said["whose"] for said in _LAST_YEAR.finditer(question)):
        return None
    return (
        f'Today is {_day(today)}, so "last year" is {today.year - 1}, not {today.year}.'
    )


@cache
def _season(season: int, data_dir: Path) -> tuple[RoundSchedule, ...]:
    """One season's rounds. The files ship with the code, so each is read once
    per process, and one that can't be read is logged once and left out."""
    try:
        return tuple(load_schedule(season, data_dir))
    except Exception:
        logger.warning(
            "The %s schedule file can't be read; the chat's calendar goes without it",
            season,
            exc_info=True,
        )
        return ()


def season_rounds(season: int, data_dir: Path = DATA_DIR) -> tuple[RoundSchedule, ...]:
    """One season's rounds from its schedule file, read once per process; ()
    when there's no file or it can't be read."""
    return _season(season, data_dir)


def race_calendar_note(
    now: datetime | None = None,
    data_dir: Path = DATA_DIR,
    *,
    reader: ZoneInfo | None = None,
) -> str | None:
    """The calendar note for the chat's prompt, from last season's, this
    season's and next season's files; None when none is there or one can't be
    read (the chat then answers without it). ``reader``: the reader's time
    zone (reader_zone), for times in the reader's own clock too."""
    now = (now or datetime.now(UTC)).astimezone(UTC)
    try:
        rounds = [
            weekend
            for season in (now.year - 1, now.year, now.year + 1)
            for weekend in _season(season, data_dir)
        ]
        return calendar_note(now, rounds, reader)
    except Exception:
        logger.exception("Race calendar unavailable; answering without it")
        return None
