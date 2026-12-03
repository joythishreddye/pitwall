#!/usr/bin/env python3
"""Write the e2e briefing fixtures from the nine examples in tests/briefing_data.py.

Usage (from backend/):
    python scripts/write_briefing_fixtures.py

Writes frontend/e2e/fixtures/api/briefing/<example>.json, and briefing.json (the
off-season example), which the fixture API serves for /api/v1/briefing, and
briefing/standings/<example>.json, the standings at each example's moment for
the homepage's tables. Saved and made-up rows only (round 22 is Qatar's real
result, saved from production on Dec 2, 2026): no database, network or keys.
Rerun it after changing the briefing's rules or its page, and commit what it
writes; test_briefing_route.py fails while the committed files differ.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

# The app's settings need these to import (the same placeholders as
# tests/conftest.py); nothing here reaches a real service
os.environ.setdefault("SUPABASE_URL", "https://test.supabase.co")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-key")
os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("LLM_PROVIDER", "groq")
os.environ.setdefault("GROQ_API_KEY", "gsk_test")
os.environ.setdefault("LLM_MODEL", "openai/gpt-oss-120b")
os.environ.setdefault("LLM_INTENT_MODEL", "openai/gpt-oss-20b")

from tests.briefing_data import write_fixtures


def main() -> None:
    for path in write_fixtures():
        print(f"wrote {path}")


if __name__ == "__main__":
    main()
