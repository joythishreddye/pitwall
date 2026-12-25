"""A driver's career and by-season points: the standings' sprints count."""

from unittest.mock import MagicMock

from app.api.routes.drivers import _compute_career_stats


class _Query:
    """Just enough of a PostgREST query to run on dict rows."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows

    def select(self, *_args: object, **_kwargs: object) -> "_Query":
        return self

    def eq(self, column: str, value: object) -> "_Query":
        return _Query([r for r in self.rows if r.get(column) == value])

    def in_(self, column: str, values: list) -> "_Query":
        return _Query([r for r in self.rows if r.get(column) in values])

    def order(self, column: str, desc: bool = False) -> "_Query":
        return _Query(sorted(self.rows, key=lambda r: r[column], reverse=desc))

    def range(self, start: int, end: int) -> "_Query":
        return _Query(self.rows[start : end + 1])

    def limit(self, count: int) -> "_Query":
        return _Query(self.rows[:count])

    def execute(self) -> MagicMock:
        return MagicMock(data=self.rows, count=len(self.rows))


def _db(tables: dict[str, list[dict]]) -> MagicMock:
    db = MagicMock()
    db.table.side_effect = lambda name: _Query(tables.get(name, []))
    return db


ANT, OTHER = 3, 9


def _result(
    season: int | None, points: float | None, position: int | None, rnd: int = 1
) -> dict:
    return {
        "driver_id": ANT,
        "position": position,
        "points": points,
        "races": {"season": season, "round": rnd} if season is not None else None,
    }


def _standing(season: int, rnd: int, points: float, entity_id: int = ANT) -> dict:
    return {
        "season": season,
        "round": rnd,
        "points": points,
        "entity_id": entity_id,
        "type": "driver",
        "position": 2,
    }


def test_season_points_come_from_the_latest_standings_with_sprints():
    # 2026: Grand Prix points 25 + 18 = 43; the standings after round 2 hold 51
    # (a sprint's 8)
    db = _db(
        {
            "race_results": [_result(2026, 25, 1, 1), _result(2026, 18, 2, 2)],
            "standings": [_standing(2026, 1, 25), _standing(2026, 2, 51)],
        }
    )
    stats, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert [(s.season, s.points) for s in seasons] == [(2026, 51.0)]
    assert stats.points == 51.0
    assert stats.wins == 1 and stats.races == 2


def test_the_latest_round_wins_whatever_order_the_rows_come_in():
    db = _db(
        {
            "race_results": [_result(2026, 25, 1, 1)],
            "standings": [
                _standing(2026, 3, 70),
                _standing(2026, 1, 33),
                _standing(2026, 2, 51),
            ],
        }
    )
    _, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert seasons[0].points == 70.0


def test_a_season_with_no_standings_keeps_its_race_points():
    # 2025 has stored standings (a final row only), 2024 none: 2024 sums its races
    db = _db(
        {
            "race_results": [
                _result(2024, 10, 4),
                _result(2024, 6, 6),
                _result(2025, 12, 5),
            ],
            "standings": [_standing(2025, 24, 150.5)],
        }
    )
    stats, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert [(s.season, s.points) for s in seasons] == [(2024, 16.0), (2025, 150.5)]
    assert stats.points == 166.5


def test_results_after_the_latest_standings_add_their_points():
    # standings stored after round 2 (51 with a sprint); round 3's Grand Prix (15)
    # is in, its standings aren't yet
    db = _db(
        {
            "race_results": [
                _result(2026, 25, 1, 1),
                _result(2026, 18, 2, 2),
                _result(2026, 15, 3, 3),
            ],
            "standings": [_standing(2026, 1, 25), _standing(2026, 2, 51)],
        }
    )
    stats, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert seasons[0].points == 66.0
    assert stats.points == 66.0


def test_another_drivers_standings_never_count():
    db = _db(
        {
            "race_results": [_result(2026, 25, 1)],
            "standings": [
                _standing(2026, 1, 25),
                _standing(2026, 2, 400, entity_id=OTHER),
            ],
        }
    )
    stats, _ = _compute_career_stats(db, ANT, "antonelli")
    assert stats.points == 25.0


def test_a_standings_season_with_no_race_results_adds_no_season():
    # a standings season with no race in race_results (none stored) isn't invented
    db = _db(
        {
            "race_results": [_result(2026, 25, 1)],
            "standings": [_standing(2026, 1, 25), _standing(2019, 21, 99)],
        }
    )
    stats, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert [s.season for s in seasons] == [2026]
    assert stats.points == 25.0


def test_a_result_with_no_season_keeps_its_points_in_the_career_total():
    db = _db(
        {
            "race_results": [_result(2026, 25, 1), _result(None, 4, 7)],
            "standings": [_standing(2026, 1, 33)],
        }
    )
    stats, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert [(s.season, s.points) for s in seasons] == [(2026, 33.0)]
    assert stats.points == 37.0
    assert stats.races == 2


def test_a_standings_row_missing_its_points_is_skipped():
    db = _db(
        {
            "race_results": [_result(2026, 25, 1)],
            "standings": [
                _standing(2026, 1, 25),
                {**_standing(2026, 2, 0), "points": None},
            ],
        }
    )
    _, seasons = _compute_career_stats(db, ANT, "antonelli")
    assert seasons[0].points == 25.0


def test_a_title_needs_the_lead_at_the_seasons_latest_round_from_any_driver():
    # Seasons before this site's first have no schedule file, so leading the
    # latest stored round is the title. He led 2018 to its end. He led 2019
    # after round 21, but round 22's standings came in with only another
    # driver's row, so 2019's latest round is 22 and he didn't lead it.
    db = _db(
        {
            "race_results": [_result(2018, 25, 1, 21), _result(2019, 25, 1, 21)],
            # Ids too: the page reads its leading rows in pages ordered by id
            "standings": [
                {**_standing(2018, 21, 300), "position": 1, "id": 1},
                {**_standing(2019, 21, 300), "position": 1, "id": 2},
                {**_standing(2019, 22, 310, entity_id=OTHER), "id": 3},
            ],
        }
    )
    stats, _ = _compute_career_stats(db, ANT, "antonelli")
    assert stats.championships == 1


def test_poles_are_the_races_he_started_first() -> None:
    first, sixth, pit_lane = (_result(2026, 0, 5, rnd) for rnd in (1, 2, 3))
    first["grid"], sixth["grid"], pit_lane["grid"] = 1, 6, 0
    db = _db(
        {
            "race_results": [first, sixth, pit_lane],
            # Fastest in qualifying twice: once he had a penalty and started sixth
            "qualifying_results": [
                {"driver_id": ANT, "position": 1},
                {"driver_id": ANT, "position": 1},
            ],
        }
    )
    stats, _ = _compute_career_stats(db, ANT, "antonelli")
    assert stats.poles == 1


def test_sao_paulo_2022s_pole_goes_to_magnussen_on_his_page_too() -> None:
    eighth, first = _result(2022, 0, 1, 21), _result(2022, 0, 1, 21)
    eighth["grid"], first["grid"] = 8, 1
    magnussen, _ = _compute_career_stats(
        _db({"race_results": [eighth]}), ANT, "kevin_magnussen"
    )
    russell, _ = _compute_career_stats(_db({"race_results": [first]}), ANT, "russell")
    assert (magnussen.poles, russell.poles) == (1, 0)
