"""The read-only Render logs script: what it sends, paging, and failures."""

import importlib.util
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

_PATH = Path(__file__).resolve().parents[1] / "scripts" / "render_logs.py"
_spec = importlib.util.spec_from_file_location("render_logs", _PATH)
rl = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(rl)

KEY = "rnd_test_key_never_printed"
START = datetime(2026, 12, 14, 0, 0, tzinfo=UTC)
END = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)


def _settings() -> "rl.LogSettings":
    return rl.LogSettings(
        render_logs_api_key=KEY,
        render_owner_id="tea-owner",
        render_service_id="srv-api",
    )


def _line(n: int, level: str = "error") -> dict:
    return {
        "id": f"l{n}",
        "timestamp": f"2026-12-14T11:{n:02d}:00Z",
        "message": f"line {n}",
        "labels": [{"name": "level", "value": level}],
    }


def test_a_request_is_a_get_with_the_key_the_workspace_and_the_service() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"hasMore": False, "logs": [_line(1)]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(
            client, _settings(), START, END, levels=["error"], texts=["429"]
        )

    assert [line["id"] for line in lines] == ["l1"]
    assert stopped is None
    (request,) = seen
    assert request.method == "GET"
    assert str(request.url).startswith(rl.LOGS_URL)
    assert request.headers["Authorization"] == f"Bearer {KEY}"
    params = request.url.params
    assert params["ownerId"] == "tea-owner"
    assert params["resource"] == "srv-api"
    assert params["limit"] == "100"
    assert params.get_list("level") == ["error"]
    assert params.get_list("text") == ["429"]
    assert params["startTime"] == START.isoformat()


def test_pages_follow_the_next_window_until_render_says_no_more() -> None:
    windows: list[tuple[str, str]] = []
    pages = [
        {
            "hasMore": True,
            "nextStartTime": "2026-12-14T00:00:00+00:00",
            "nextEndTime": "2026-12-14T06:00:00+00:00",
            "logs": [_line(1)],
        },
        {"hasMore": False, "logs": [_line(2)]},
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        windows.append((request.url.params["startTime"], request.url.params["endTime"]))
        return httpx.Response(200, json=pages[len(windows) - 1])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END)

    assert [line["id"] for line in lines] == ["l1", "l2"]
    assert stopped is None
    assert windows[1] == ("2026-12-14T00:00:00+00:00", "2026-12-14T06:00:00+00:00")


def test_paging_sends_render_timestamps_back_unchanged() -> None:
    # Cutting a nanosecond timestamp to microseconds could skip a line stamped
    # inside that last microsecond, so Render's own strings go back as written
    windows: list[tuple[str, str]] = []
    pages = [
        {
            "hasMore": True,
            "nextStartTime": "2026-12-14T00:00:00.123456789Z",
            "nextEndTime": "2026-12-14T06:00:00.987654321Z",
            "logs": [_line(1)],
        },
        {"hasMore": False, "logs": [_line(2)]},
    ]

    def handler(request: httpx.Request) -> httpx.Response:
        windows.append((request.url.params["startTime"], request.url.params["endTime"]))
        return httpx.Response(200, json=pages[len(windows) - 1])

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END)

    assert len(lines) == 2 and stopped is None
    assert windows[1] == (
        "2026-12-14T00:00:00.123456789Z",
        "2026-12-14T06:00:00.987654321Z",
    )


@pytest.mark.parametrize("next_start", [None, 17, ["2026-12-14T00:00:00Z"]])
def test_a_next_window_that_isnt_text_stops_paging(next_start: object) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        body = {
            "hasMore": True,
            "nextStartTime": next_start,
            "nextEndTime": "2026-12-14T06:00:00Z",
            "logs": [_line(1)],
        }
        return httpx.Response(200, json=body)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END)

    assert calls == 1 and len(lines) == 1
    assert stopped == "Render gave no next page"


@pytest.mark.parametrize(
    ("reply", "reason"),
    [
        (httpx.Response(429, json={"message": f"slow down {KEY}"}), "HTTP 429"),
        (httpx.Response(200, text="<html>busy</html>"), "an unreadable reply"),
        (httpx.Response(200, json={"logs": {"l9": "x"}}), "an unreadable reply"),
        (None, "ReadTimeout"),
    ],
)
def test_a_later_page_that_fails_keeps_the_lines_already_read(
    reply: httpx.Response | None, reason: str
) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            body = {
                "hasMore": True,
                "nextStartTime": "2026-12-14T00:00:00Z",
                "nextEndTime": "2026-12-14T06:00:00Z",
                "logs": [_line(1), _line(2)],
            }
            return httpx.Response(200, json=body)
        if reply is None:
            raise httpx.ReadTimeout("timed out", request=request)
        return reply

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END)

    assert [line["id"] for line in lines] == ["l1", "l2"]
    assert stopped == f"a later page failed, {reason}"
    assert KEY not in stopped


def test_paging_stops_at_the_page_cap() -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json={
                "hasMore": True,
                "nextStartTime": START.isoformat(),
                "nextEndTime": END.isoformat(),
                "logs": [_line(calls)],
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END, max_pages=3)

    assert calls == 3 and len(lines) == 3
    # Older lines were left out, and the summary has to say so
    assert stopped == "the 3-page cap"


def test_paging_with_no_next_window_also_says_lines_were_left_out() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"hasMore": True, "logs": [_line(1)]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        lines, stopped = rl.fetch_logs(client, _settings(), START, END)

    assert len(lines) == 1 and stopped == "Render gave no next page"


@pytest.mark.parametrize("status", [401, 403, 500])
def test_a_refusal_prints_the_fixed_message_never_the_key_or_render_text(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], status: int
) -> None:
    monkeypatch.setenv("RENDER_LOGS_API_KEY", KEY)
    monkeypatch.setenv("RENDER_OWNER_ID", "tea-owner")
    monkeypatch.setenv("RENDER_SERVICE_ID", "srv-api")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"message": f"bad key {KEY}"})

    real_client = httpx.Client

    def mocked_client(**kwargs: object) -> httpx.Client:
        return real_client(transport=httpx.MockTransport(handler))

    monkeypatch.setattr(rl.httpx, "Client", mocked_client)

    assert rl.main(["--hours", "1"]) == 1
    captured = capsys.readouterr()
    assert f"{rl.FAILED} (HTTP {status})." in captured.err
    assert KEY not in captured.out + captured.err


def _mock_main(monkeypatch: pytest.MonkeyPatch, handler) -> None:
    monkeypatch.setenv("RENDER_LOGS_API_KEY", KEY)
    monkeypatch.setenv("RENDER_OWNER_ID", "tea-owner")
    monkeypatch.setenv("RENDER_SERVICE_ID", "srv-api")
    real_client = httpx.Client

    def mocked_client(**kwargs: object) -> httpx.Client:
        return real_client(transport=httpx.MockTransport(handler))

    monkeypatch.setattr(rl.httpx, "Client", mocked_client)


def test_a_cut_off_run_says_older_lines_arent_shown(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "hasMore": True,
                "nextStartTime": START.isoformat(),
                "nextEndTime": END.isoformat(),
                "logs": [_line(1)],
            },
        )

    _mock_main(monkeypatch, handler)
    assert rl.main(["--hours", "24"]) == 0
    out = capsys.readouterr().out
    assert f"Stopped at {rl.MAX_PAGES} lines" in out


def test_an_unreadable_reply_prints_the_fixed_message(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=f"<html>{KEY}</html>")

    _mock_main(monkeypatch, handler)
    assert rl.main(["--hours", "1"]) == 1
    captured = capsys.readouterr()
    assert f"{rl.FAILED} (an unreadable reply)." in captured.err
    assert KEY not in captured.out + captured.err


def test_a_missing_setting_prints_its_name_never_a_value(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    # No .env here, so only the environment counts (never the real backend/.env)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("RENDER_LOGS_API_KEY", KEY)
    monkeypatch.delenv("RENDER_OWNER_ID", raising=False)
    monkeypatch.delenv("RENDER_SERVICE_ID", raising=False)

    assert rl.main(["--hours", "1"]) == 2
    captured = capsys.readouterr()
    assert "RENDER_OWNER_ID, RENDER_SERVICE_ID" in captured.err
    assert "never_printed" not in captured.out + captured.err


def test_a_settings_error_never_shows_what_was_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Without hide_input_in_errors, pydantic prints the merged settings cut to
    # their ends: the tail of a secret (app/config.py has the same guard)
    monkeypatch.setenv("RENDER_LOGS_API_KEY", KEY)
    monkeypatch.delenv("RENDER_OWNER_ID", raising=False)
    with pytest.raises(rl.ValidationError) as info:
        rl.LogSettings(_env_file=None)
    assert "input_value" not in str(info.value)
    assert "never_printed" not in str(info.value)


def test_a_line_loses_its_control_characters() -> None:
    line = {"timestamp": "t", "message": "GET /\x1b[2J\x07 HTTP/1.1"}
    assert rl.format_line(line) == "t - GET /?[2J? HTTP/1.1"


def test_a_line_prints_its_time_level_and_message() -> None:
    assert rl.format_line(_line(5, "warning")) == "2026-12-14T11:05:00Z warning line 5"
    assert rl.format_line({"message": "bare"}) == "? - bare"


def test_a_later_page_that_fails_still_prints_the_lines_read(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            body = {
                "hasMore": True,
                "nextStartTime": "2026-12-14T00:00:00Z",
                "nextEndTime": "2026-12-14T06:00:00Z",
                "logs": [_line(1)],
            }
            return httpx.Response(200, json=body)
        return httpx.Response(429, json={"message": f"slow down {KEY}"})

    _mock_main(monkeypatch, handler)
    assert rl.main(["--hours", "24"]) == 0
    captured = capsys.readouterr()
    assert "line 1" in captured.out
    assert "Stopped at 1 lines (a later page failed, HTTP 429)" in captured.out
    assert KEY not in captured.out + captured.err


@pytest.mark.parametrize(
    ("reply", "reason"),
    [
        (None, "ConnectError"),
        (httpx.Response(200, json={"logs": "l1"}), "an unreadable reply"),
        (httpx.Response(200, json={"logs": ["l1"]}), "an unreadable reply"),
    ],
)
def test_a_first_page_that_fails_prints_the_fixed_message(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    reply: httpx.Response | None,
    reason: str,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if reply is None:
            raise httpx.ConnectError(f"no route {KEY}", request=request)
        return reply

    _mock_main(monkeypatch, handler)
    assert rl.main(["--hours", "1"]) == 1
    captured = capsys.readouterr()
    assert f"{rl.FAILED} ({reason})." in captured.err
    assert KEY not in captured.out + captured.err


@pytest.mark.parametrize("hours", ["nan", "inf", "-inf", "0", "-5", "1e9", "169", "x"])
def test_hours_must_be_a_number_above_0_and_at_most_a_week(
    capsys: pytest.CaptureFixture[str], hours: str
) -> None:
    # argparse refuses before any setting is read or request is sent
    with pytest.raises(SystemExit) as info:
        rl.main([f"--hours={hours}"])
    assert info.value.code == 2
    assert "at most 168" in capsys.readouterr().err


def test_a_week_of_hours_is_allowed(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"hasMore": False, "logs": [_line(1)]})

    _mock_main(monkeypatch, handler)
    assert rl.main(["--hours", "168", "--level", "error", "--text", "429"]) == 0
    (request,) = seen
    assert request.url.params.get_list("level") == ["error"]
    assert request.url.params.get_list("text") == ["429"]
    assert "1 lines" in capsys.readouterr().out


def test_a_label_that_isnt_an_object_is_skipped() -> None:
    line = {"timestamp": "t", "message": "m", "labels": ["level", {"name": "x"}]}
    assert rl.format_line(line) == "t - m"
    assert rl.format_line({"timestamp": "t", "message": "\x9b31m"}) == "t - ?31m"
