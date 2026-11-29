"""A race's date at its circuit, from the stored UTC date and start."""

from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from app import race_days
from app.race_days import CIRCUIT_ZONES, local_date


@pytest.mark.parametrize(
    ("season", "rnd", "day", "start", "expected"),
    [
        # As stored: Saturday night in Las Vegas is Sunday in UTC
        (2023, 21, "2023-11-19", "06:00:00", "2023-11-18"),  # 22:00 PST
        (2025, 22, "2025-11-23", "04:00:00", "2025-11-22"),  # 20:00 PST
        (2026, 21, "2026-11-22", "04:00:00Z", "2026-11-21"),  # with Jolpica's Z
    ],
)
def test_las_vegas_runs_on_saturday_night_local(
    season, rnd, day, start, expected
) -> None:
    assert local_date(season, rnd, day, start, "vegas") == expected


def test_las_vegas_2024_reads_saturday_before_and_after_its_refresh() -> None:
    # Jolpica's row pairs the local date with the UTC time; the override moves
    # it to 2024-11-24 at the next refresh, and the day reads right either way
    assert local_date(2024, 22, "2024-11-23", "06:00:00", "vegas") == "2024-11-23"
    assert local_date(2024, 22, "2024-11-24", "06:00:00", "vegas") == "2024-11-23"


@pytest.mark.parametrize(
    ("day", "start", "circuit"),
    [
        ("2026-03-08", "04:00:00", "albert_park"),  # 15:00 in Melbourne
        ("2026-03-29", "05:00:00", "suzuka"),  # 14:00 in Japan
        ("2026-10-11", "12:00:00", "marina_bay"),  # 20:00 in Singapore
        ("2026-11-01", "17:00:00", "interlagos"),  # 14:00 in São Paulo
        ("2026-10-25", "20:00:00", "rodriguez"),  # 14:00 in Mexico City
        ("2026-05-03", "17:00:00", "miami"),  # 13:00 in Miami
    ],
)
def test_other_races_keep_their_stored_day(day, start, circuit) -> None:
    assert local_date(int(day[:4]), 1, day, start, circuit) == day


@pytest.mark.parametrize(
    ("day", "start", "circuit"),
    [
        ("2026-11-22", None, "vegas"),  # no start time
        ("2026-11-22", "04:00:00", None),  # no circuit
        ("2026-11-22", "04:00:00", "reims"),  # a circuit with no zone listed
        ("2026-11-22", "4pm", "vegas"),  # a time it can't read
        ("not a date", "04:00:00", "vegas"),
    ],
)
def test_without_what_it_needs_it_keeps_the_stored_date(day, start, circuit) -> None:
    assert local_date(2026, 21, day, start, circuit) == day


def test_no_date_stays_none() -> None:
    assert local_date(2026, 21, None, "04:00:00", "vegas") is None


def test_every_circuit_with_a_race_doc_has_a_zone() -> None:
    # The race docs are named <season>-r<round>-<circuit ref>.md, one per race
    races = Path(__file__).resolve().parents[1] / "knowledge" / "races"
    refs = {p.stem.split("-", 2)[2] for p in races.glob("*.md")}
    assert refs, "no race docs found"
    assert refs <= CIRCUIT_ZONES.keys(), sorted(refs - CIRCUIT_ZONES.keys())


def test_every_zone_loads() -> None:
    # A name the tzdata package doesn't ship would 500 that circuit's race page
    for ref, zone in CIRCUIT_ZONES.items():
        assert ZoneInfo(zone).key == zone, ref


def test_a_malformed_overrides_file_keeps_the_stored_values(monkeypatch) -> None:
    def broken(*_args):
        raise ValueError("race_starts.json: 2026/21 isn't HH:MM:SSZ")

    monkeypatch.setattr(race_days, "race_date", broken)
    monkeypatch.setattr(race_days, "race_time", broken)
    # the stored 2026 row, converted as usual
    assert local_date(2026, 21, "2026-11-22", "04:00:00", "vegas") == "2026-11-21"
