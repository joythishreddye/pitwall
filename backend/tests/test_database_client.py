"""The database client every route shares, and how its requests go out."""

import httpx
import pytest

import app.db.supabase as database


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[tuple[bool, httpx.Request]]:
    """What a new client sends, each with whether its connection could be HTTP/2."""
    requests: list[tuple[bool, httpx.Request]] = []

    def answer(
        transport: httpx.HTTPTransport, request: httpx.Request
    ) -> httpx.Response:
        requests.append((transport._pool._http2, request))
        return httpx.Response(200, json=[{"id": 1}])

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", answer)
    monkeypatch.setattr(database, "_client", None)
    # The library takes only a key shaped like a real one
    monkeypatch.setattr(database.settings, "supabase_service_role_key", "a.test.key")
    return requests


def test_no_two_requests_share_a_connection(
    sent: list[tuple[bool, httpx.Request]],
) -> None:
    """HTTP/2 would put them all on one, which one thread can break for the rest."""
    db = database.get_supabase()
    db.table("races").select("id").execute()
    db.table("races").insert({"id": 1}).execute()
    db.rpc("match_chunks", {"count": 5}).execute()

    assert [http2 for http2, _ in sent] == [False, False, False]


def test_a_request_goes_to_the_same_place_with_the_key(
    sent: list[tuple[bool, httpx.Request]],
) -> None:
    rows = database.get_supabase().table("races").select("id").eq("season", 2026)

    assert rows.execute().data == [{"id": 1}]
    [(_, request)] = sent
    address = "https://test.supabase.co/rest/v1/races?select=id&season=eq.2026"
    assert (request.method, str(request.url)) == ("GET", address)
    assert request.headers["apikey"] == "a.test.key"
    assert request.headers["authorization"] == "Bearer a.test.key"
    assert request.headers["accept-profile"] == "public"
    assert request.extensions["timeout"]["read"] == 120


def test_every_route_has_the_same_client(
    sent: list[tuple[bool, httpx.Request]],
) -> None:
    assert database.get_supabase() is database.get_supabase()
