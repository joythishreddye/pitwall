import logging
from collections.abc import Callable
from typing import Any

from postgrest.utils import SyncClient
from supabase import Client, create_client

from app.config import settings

logger = logging.getLogger(__name__)

_client: Client | None = None

# PostgREST returns at most this many rows per request, whatever .limit() says
PAGE_SIZE = 1000


def fetch_all(build: Callable[[], Any], page_size: int = PAGE_SIZE) -> list[dict]:
    """Read every row of a query, one page at a time.

    PostgREST silently caps each response at 1,000 rows, so a plain
    ``.limit(10000).execute()`` truncates large reads.

    Args:
        build: Returns a fresh query builder ordered on a unique column, so
            pages neither overlap nor skip rows.
        page_size: Rows per request; must not exceed the server's row cap.
    """
    rows: list[dict] = []
    start = 0
    while True:
        page = build().range(start, start + page_size - 1).execute().data or []
        rows.extend(page)
        if len(page) < page_size:
            return rows
        start += page_size


def _on_connections_of_their_own(client: Client) -> Client:
    """Have the client send each request on a connection no other thread is using.

    Left alone, the library sends them all on one HTTP/2 connection. Routes read the
    database from several threads at once, and a thread reading that connection while
    another writes to it can be told it's closed when it isn't. Every request under
    way then fails with "Server disconnected", and pages say they couldn't load.
    """
    shared = client.postgrest.session
    client.postgrest.session = SyncClient(
        base_url=shared.base_url,
        headers=shared.headers,
        timeout=shared.timeout,
        follow_redirects=True,
        http2=False,
    )
    shared.close()
    return client


def get_supabase() -> Client:
    """Return a singleton Supabase client, creating it on first call."""
    global _client
    if _client is None:
        _client = _on_connections_of_their_own(
            create_client(
                settings.supabase_url,
                settings.supabase_service_role_key,
            )
        )
    return _client


def ping_supabase() -> None:
    """Validate Supabase connectivity by running a trivial query."""
    client = get_supabase()
    client.table("circuits").select("id", count="exact").limit(0).execute()
    logger.info("Supabase connection verified")
