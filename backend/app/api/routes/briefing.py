"""Briefing router: the homepage's race engineer briefing (plan U4).

One plain ``def`` route, run in FastAPI's threadpool since the Supabase client
is sync. The database rows are cached for a minute; the view, its lines and
its times are worked out on every request from the cached rows and the clock,
so a cached answer is never a stale view.
"""

import logging
import threading
import time
from collections.abc import Callable, Hashable
from datetime import UTC, datetime
from typing import Annotated, Generic, TypeVar

from fastapi import APIRouter, Depends, HTTPException
from supabase import Client

from app.api.routes.standings import get_standings_progression
from app.briefing.page import BriefingPage, TitleFightDriver, briefing_page
from app.briefing.snapshot import Rows, assemble, load_rows
from app.db.supabase import get_supabase
from app.headshots import headshot_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/briefing", tags=["briefing"])

CACHE_SECONDS = 60.0
TITLE_FIGHT_DRIVERS = 5
# headshot_url takes the latest round up to this one: a whole season
_WHOLE_SEASON = 10_000

K = TypeVar("K", bound=Hashable)
V = TypeVar("V")


class Cache(Generic[K, V]):
    """Values kept for ``seconds`` by key, on a clock tests can swap."""

    def __init__(
        self, seconds: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.seconds = seconds
        self.clock = clock
        self._items: dict[K, tuple[float, V]] = {}
        self._lock = threading.Lock()

    def get(self, key: K, load: Callable[[], V]) -> V:
        """The cached value for ``key``, or ``load()``'s, kept from now."""
        with self._lock:
            hit = self._items.get(key)
            if hit is not None and self.clock() - hit[0] < self.seconds:
                return hit[1]
        value = load()
        with self._lock:
            self._items[key] = (self.clock(), value)
        return value

    def clear(self) -> None:
        with self._lock:
            self._items.clear()


rows_cache: Cache[str, Rows] = Cache(CACHE_SECONDS)
title_fight_cache: Cache[int, list[TitleFightDriver]] = Cache(CACHE_SECONDS)


def clear_caches() -> None:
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
            without its grid slots).
    """
    now = _now()
    try:
        moment = assemble(rows_cache.get("rows", lambda: load_rows(db)), now)
        season = moment.snapshot.season
        return briefing_page(
            moment,
            now,
            tz,
            _headshots(season, moment.photo_round),
            lambda year: title_fight_cache.get(year, lambda: title_fight(db, year)),
        )
    except ValueError as exc:
        logger.warning("The briefing can't be built: %s", exc)
        raise HTTPException(
            status_code=503, detail="The briefing isn't available right now"
        ) from exc
