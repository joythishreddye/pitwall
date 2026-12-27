"""Briefing router: the homepage's race engineer briefing.

One plain ``def`` route, run in FastAPI's threadpool since the Supabase client
is sync. The database rows are fresh for a minute, and older ones are still
served while one thread reads them again, so nobody waits for the database after
a quiet spell. The view, its lines and its times are worked out on every request
from the cached rows and the clock, so a cached answer is never a stale view.
"""

import logging
import threading
import time
from collections.abc import Callable, Hashable
from concurrent.futures import Future
from datetime import UTC, datetime
from typing import Annotated, Generic, TypeVar

from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.api.routes.standings import get_standings_progression
from app.briefing.clock import Phase
from app.briefing.page import (
    BriefingPage,
    TitleFightDriver,
    briefing_page,
    ends_on_standings,
)
from app.briefing.snapshot import Moment, Rows, assemble, load_rows
from app.db.supabase import get_supabase
from app.headshots import headshot_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/briefing", tags=["briefing"])

CACHE_SECONDS = 60.0
# How old rows may be and still be served while they're read again. The page that gets
# old ones asks again within the hour, and it never gets them while a result is due
KEEP_SECONDS = 24 * 3600.0
# How long a request waits for the reading another has begun: about 2 s is usual
WAIT_SECONDS = 10.0
TITLE_FIGHT_DRIVERS = 5
# headshot_url takes the latest round up to this one: a whole season
_WHOLE_SEASON = 10_000

K = TypeVar("K", bound=Hashable)
V = TypeVar("V")


class Unavailable(Exception):
    """A value that couldn't be had in time."""


class Cache(Generic[K, V]):
    """Values that are fresh for ``seconds``, on a clock tests can swap.

    One that's older, but not past ``keep``, is still the answer while a thread reads
    it again, so only the first visitor of all waits. Whoever has to wait shares the
    reading under way and how it ends. A key is never read twice at once, however slow
    the database is: nobody waits for long, but the reading goes on.
    """

    def __init__(
        self,
        seconds: float,
        clock: Callable[[], float] = time.monotonic,
        keep: float = 0.0,
        run: Callable[[Callable[[], None]], None] | None = None,
    ) -> None:
        self.seconds = seconds
        self.clock = clock
        self.keep = keep
        self._run = run or _in_background
        # Each value with the time its reading began
        self._items: dict[K, tuple[float, V]] = {}
        # Each key's reading under way. One begun before a clear isn't in here any more,
        # so its value isn't kept
        self._readings: dict[K, Future[V]] = {}
        self._lock = threading.Lock()

    def get(
        self,
        key: K,
        load: Callable[[], V],
        will_do: Callable[[V], bool] | None = None,
        sound: Callable[[V], bool] | None = None,
    ) -> V:
        """The cached value for ``key``, or ``load()``'s.

        An old one that ``will_do`` turns down isn't the answer: the caller waits.
        One read behind an old answer that ``sound`` turns down doesn't replace it.

        Raises:
            Unavailable: the reading takes longer than ``WAIT_SECONDS``, or there was no
                thread for it.
        """
        with self._lock:
            item = self._items.get(key)
        if item is not None and self._age(item) < self.seconds:
            return item[1]
        answers = (
            item is not None
            and self._age(item) < self.keep
            and (will_do is None or will_do(item[1]))
        )
        with self._lock:
            read_since = self._items.get(key) is not item
            reading = self._readings.get(key)
            begins = reading is None and not read_since
            if reading is None:
                reading = Future()
            if begins:
                self._readings[key] = reading
        if read_since:
            return self.get(key, load, will_do, sound)
        if begins:
            self._begin(key, load, reading, answers, sound)
        if item is not None and answers:
            return item[1]
        try:
            return reading.result(WAIT_SECONDS)
        except TimeoutError as exc:
            raise Unavailable("the briefing's data took too long to read") from exc

    def _age(self, item: tuple[float, V]) -> float:
        return self.clock() - item[0]

    def _begin(
        self,
        key: K,
        load: Callable[[], V],
        reading: Future[V],
        behind: bool,
        sound: Callable[[V], bool] | None,
    ) -> None:
        """Reads ``key`` on a thread of its own and says so to whoever waits. A
        reading that fails leaves the old value, and the next request tries again."""

        def read() -> None:
            began = self.clock()
            try:
                value = load()
                stays = behind and sound is not None and not sound(value)
            except Exception as exc:
                logger.exception("The briefing's data couldn't be read")
                self._end(key, reading)
                reading.set_exception(exc)
            else:
                self._end(key, reading, None if stays else (began, value))
                reading.set_result(value)

        try:
            self._run(read)
        except RuntimeError:
            logger.exception("There was no thread to read the briefing's data on")
            self._end(key, reading)
            reading.set_exception(Unavailable("no thread to read it on"))

    def _end(
        self, key: K, reading: Future[V], item: tuple[float, V] | None = None
    ) -> None:
        with self._lock:
            if self._readings.get(key) is not reading:
                return
            del self._readings[key]
            if item is not None:
                self._items[key] = item

    def clear(self) -> None:
        """Forgets everything, a reading under way too: for tests alone, since the next
        one can then begin beside it."""
        with self._lock:
            self._items.clear()
            self._readings.clear()


def _in_background(work: Callable[[], None]) -> None:
    threading.Thread(target=work, name="briefing-reload", daemon=True).start()


rows_cache: Cache[str, Rows] = Cache(CACHE_SECONDS, keep=KEEP_SECONDS)
# By season and everyone's points in it, so one never sits under other standings than
# its own: a round more, or a correction, is another key
FightKey = tuple[int, frozenset[tuple[str, float]]]
title_fight_cache: Cache[FightKey, list[TitleFightDriver]] = Cache(
    CACHE_SECONDS, keep=KEEP_SECONDS
)


def clear_caches() -> None:
    """For the tests, which each start afresh: nothing in the app clears them."""
    rows_cache.clear()
    title_fight_cache.clear()


def get_db() -> Client:
    """Return the Supabase singleton client."""
    return get_supabase()


DB = Annotated[Client, Depends(get_db)]


def _now() -> datetime:
    """The clock; tests replace it."""
    return datetime.now(UTC)


def _headshots(season: int, rnd: int) -> Callable[[str], str | None]:
    """A driver code's photo link for this round, else from his latest round
    last season, else None (the page shows his code)."""

    def headshot(code: str) -> str | None:
        try:
            return headshot_url(season, rnd, code) or headshot_url(
                season - 1, _WHOLE_SEASON, code
            )
        except ValueError:
            logger.exception("The photo links file can't be read")
            return None

    return headshot


def title_fight(db: Client, season: int) -> list[TitleFightDriver]:
    """The top five's points round by round: the off-season picture."""
    return [
        TitleFightDriver.model_validate(p.model_dump())
        for p in get_standings_progression(season, db, top=TITLE_FIGHT_DRIVERS)
    ]


@router.get("", response_model=BriefingPage)
def get_briefing(db: DB, tz: str | None = None) -> BriefingPage:
    """The briefing for right now, with times in the reader's zone.

    Args:
        db: Injected Supabase client.
        tz: The reader's IANA zone ("America/Los_Angeles"). An unknown or
            missing zone gives UTC times, never a 422.

    Raises:
        HTTPException: 503 when the data can't make the view (say, a podium
            without its grid slots), or takes too long to read.
    """
    now = _now()

    def made(rows: Rows) -> Moment | None:
        """What rows make of right now, or None when there's no page in them: half a
        refresh, or a table read empty. Whatever is wrong with them, they aren't kept
        for a day because of it."""
        try:
            moment = assemble(rows, now)
            briefing_page(moment, now, None, lambda _code: None, lambda _year: [])
        except Exception:
            logger.warning("Rows that can't make a briefing", exc_info=True)
            return None
        return moment if rows.races and rows.results and rows.standings else None

    def will_do(rows: Rows) -> bool:
        """Whether rows from earlier can still answer: a result that's due, or data
        that was only half in, may have come since."""
        moment = made(rows)
        return moment is not None and moment.choice.phase != Phase.RESULTS_SOON

    try:
        rows = rows_cache.get(
            "rows", lambda: load_rows(db), will_do, lambda rows: made(rows) is not None
        )
        moment = assemble(rows, now)
        season = moment.snapshot.season
        points = moment.points_by_ref

        def adds_up(fight: list[TitleFightDriver]) -> bool:
            # Nobody in it, with points on file, is a table that was read empty
            return bool(fight or not points) and ends_on_standings(fight, points)

        return briefing_page(
            moment,
            now,
            tz,
            _headshots(season, moment.photo_round),
            lambda year: title_fight_cache.get(
                (year, frozenset(points.items())),
                lambda: title_fight(db, year),
                adds_up,
                adds_up,
            ),
        )
    except (ValueError, Unavailable) as exc:
        logger.warning("The briefing can't be built: %r", exc)
        raise HTTPException(
            status_code=503, detail="The briefing isn't available right now"
        ) from exc
