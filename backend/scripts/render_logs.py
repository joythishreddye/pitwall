#!/usr/bin/env python3
"""Read production's recent logs from Render, read-only.

Usage:
    cd backend && python scripts/render_logs.py --hours 24 --text 429
    cd backend && python scripts/render_logs.py --hours 6 --level error

Needs three settings in backend/.env or the environment:
RENDER_LOGS_API_KEY, a Render scoped API key with only Monitoring: Read (never
the "Read only" shortcut, which can also read environment variables and secret
files); RENDER_OWNER_ID, the workspace's id; RENDER_SERVICE_ID, the API's
service id. It only sends GET https://api.render.com/v1/logs, and it never
prints the key, another setting's value or Render's error text.
"""

import argparse
import math
import re
import sys
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from pydantic import SecretStr, ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

LOGS_URL = "https://api.render.com/v1/logs"
PAGE_SIZE = 100  # the endpoint's maximum
MAX_PAGES = 10  # at most 1,000 lines a run
MAX_HOURS = 168.0  # a week: a run shows at most 1,000 lines anyway
FAILED = "Render logs: the request failed"
# Terminal control characters a log line could carry (tabs and newlines kept)
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f]")


class LogSettings(BaseSettings):
    """Only this script's three settings, so it runs without the backend's keys."""

    # A missing setting must not print what was read: pydantic would show the
    # merged values (every line of backend/.env), ending with a secret's tail
    model_config = SettingsConfigDict(
        env_file=".env", extra="ignore", hide_input_in_errors=True
    )

    render_logs_api_key: SecretStr
    render_owner_id: str
    render_service_id: str


def fetch_logs(
    client: httpx.Client,
    settings: LogSettings,
    start: datetime,
    end: datetime,
    *,
    levels: list[str] | None = None,
    texts: list[str] | None = None,
    max_pages: int = MAX_PAGES,
) -> tuple[list[dict[str, Any]], str | None]:
    """The service's log lines from ``start`` to ``end``, newest first, and
    why older lines in the window were left out (None when none were).

    Follows Render's paging (``hasMore`` with ``nextStartTime`` and
    ``nextEndTime``, sent back exactly as Render wrote them) for at most
    ``max_pages`` pages. A later page that fails keeps the lines already read.

    Raises:
        httpx.HTTPError: Render refused the first page or couldn't be reached.
        ValueError: Render's first reply wasn't a JSON object of log lines.
    """
    headers = {
        "Authorization": f"Bearer {settings.render_logs_api_key.get_secret_value()}",
        "Accept": "application/json",
    }
    lines: list[dict[str, Any]] = []
    window = (start.isoformat(), end.isoformat())
    for _ in range(max_pages):
        params: list[tuple[str, str]] = [
            ("ownerId", settings.render_owner_id),
            ("resource", settings.render_service_id),
            ("startTime", window[0]),
            ("endTime", window[1]),
            ("limit", str(PAGE_SIZE)),
            ("direction", "backward"),
        ]
        params += [("level", level) for level in levels or []]
        params += [("text", text) for text in texts or []]
        try:
            body = _page(client, params, headers)
        except (httpx.HTTPError, ValueError) as error:
            if not lines:
                raise
            return lines, f"a later page failed, {_reason(error)}"
        lines.extend(body["logs"])
        if not body.get("hasMore"):
            return lines, None
        next_start, next_end = body.get("nextStartTime"), body.get("nextEndTime")
        if not (isinstance(next_start, str) and isinstance(next_end, str)):
            return lines, "Render gave no next page"
        window = (next_start, next_end)
    return lines, f"the {max_pages}-page cap"


def _page(
    client: httpx.Client, params: list[tuple[str, str]], headers: dict[str, str]
) -> dict[str, Any]:
    """One page of Render's reply, its ``logs`` checked to be a list of objects."""
    response = client.get(LOGS_URL, params=params, headers=headers)
    response.raise_for_status()
    body = response.json()
    if not isinstance(body, dict):
        raise ValueError("Render's reply wasn't a JSON object")
    logs = body.get("logs") or []
    if not isinstance(logs, list) or not all(isinstance(x, dict) for x in logs):
        raise ValueError("Render's log lines weren't a list of objects")
    return {**body, "logs": logs}


def _reason(error: Exception) -> str:
    """What failed, never Render's own text: the status, or the error's kind."""
    if isinstance(error, httpx.HTTPStatusError):
        return f"HTTP {error.response.status_code}"
    if isinstance(error, httpx.HTTPError):
        return type(error).__name__
    return "an unreadable reply"


def _hours(text: str) -> float:
    """--hours: a finite number above 0, at most a week."""
    try:
        hours = float(text)
    except ValueError:
        hours = math.nan
    if not (math.isfinite(hours) and 0 < hours <= MAX_HOURS):
        raise argparse.ArgumentTypeError(
            f"takes a number of hours above 0, at most {MAX_HOURS:g}"
        )
    return hours


def _label(line: dict[str, Any], name: str) -> str:
    for label in line.get("labels") or []:
        if isinstance(label, dict) and label.get("name") == name:
            return str(label.get("value", ""))
    return ""


def format_line(line: dict[str, Any]) -> str:
    """One log line as "time level message", without control characters (a
    request path in a log line comes from whoever sent the request)."""
    level = _label(line, "level") or "-"
    text = f"{line.get('timestamp', '?')} {level} {line.get('message', '')}"
    return _CONTROL.sub("?", text)


def main(argv: list[str] | None = None) -> int:
    """Print the matching lines; 1 when Render refused or couldn't be reached,
    2 when a setting is missing."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--hours", type=_hours, default=24.0)
    # Render reads both filters as wildcards and regular expressions, so a
    # "." or "?" in --text matches more than itself
    parser.add_argument("--level", action="append", help="error, warning, info")
    parser.add_argument("--text", action="append", help="text the line contains")
    args = parser.parse_args(argv)
    try:
        settings = LogSettings()
    except ValidationError as error:
        names = sorted({str(e["loc"][0]).upper() for e in error.errors() if e["loc"]})
        print(f"Render logs: set {', '.join(names)} (backend/.env).", file=sys.stderr)
        return 2
    end = datetime.now(UTC)
    start = end - timedelta(hours=args.hours)
    try:
        with httpx.Client(timeout=30.0) as client:
            lines, stopped = fetch_logs(
                client, settings, start, end, levels=args.level, texts=args.text
            )
    except (httpx.HTTPError, ValueError) as error:
        print(f"{FAILED} ({_reason(error)}).", file=sys.stderr)
        return 1
    for line in lines:
        print(format_line(line))
    print(f"{len(lines)} lines, {start:%Y-%m-%d %H:%M} to {end:%H:%M} UTC")
    if stopped:
        print(
            f"Stopped at {len(lines)} lines ({stopped}): older lines in the "
            "window aren't shown. Narrow --hours, or add --level or --text."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
