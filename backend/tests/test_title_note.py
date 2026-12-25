"""The chat's title notes: whether the drivers' title is decided, and who won
the teams' title once it is, from the briefing's title maths and the
season's schedule; and the constructors' standings in the chat's context."""

from datetime import datetime
from unittest.mock import MagicMock

from app.api.routes import chat as chat_route
from app.rag.title_note import team_title_note, title_note
from app.schedule import RoundSchedule, Session


def _at(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def _round(rnd: int, race: str, sprint: bool = False) -> RoundSchedule:
    start = _at(race)
    race = Session("race", start.date(), start)
    return RoundSchedule(2026, rnd, f"Round {rnd}", "ref", sprint, (race,))


def _upto(rnd: int, skip: set[int] | frozenset[int] = frozenset()) -> set[int]:
    """Rounds 1 to ``rnd`` with their Grand Prix in the standings, but ``skip``."""
    return set(range(1, rnd + 1)) - set(skip)


SEASON = [
    _round(20, "2026-11-08T17:00:00Z"),
    _round(21, "2026-11-22T04:00:00Z"),
    _round(22, "2026-11-29T16:00:00Z"),
    _round(23, "2026-12-06T13:00:00Z"),
]


def test_a_lead_bigger_than_the_points_left_is_decided() -> None:
    note = title_note(
        2026, 21, [("Kimi Antonelli", 402), ("Max Verstappen", 304)], SEASON, _upto(21)
    )

    assert note == (
        "The 2026 drivers' title is decided: Kimi Antonelli leads Max Verstappen "
        "by 98 points with 2 races left, where a driver can score at most 50 "
        "more points in total (no sprints), "
        "so Kimi Antonelli is the 2026 World Champion."
    )


def test_a_lead_the_points_left_can_close_is_still_open() -> None:
    note = title_note(
        2026, 20, [("Kimi Antonelli", 390), ("Max Verstappen", 340)], SEASON, _upto(20)
    )

    assert note == (
        "The 2026 drivers' title is still open: Kimi Antonelli leads Max Verstappen "
        "by 50 points with 3 races left, where a driver can score at most 75 "
        "more points in total (no sprints)."
    )


def test_a_lead_equal_to_the_points_left_is_still_open() -> None:
    # A tie at the end goes to countback, which he could lose
    note = title_note(2026, 21, [("A", 354), ("B", 304)], SEASON, _upto(21))

    assert note is not None
    assert "is still open" in note


def test_sprints_left_add_their_points() -> None:
    season = [*SEASON[:3], _round(23, "2026-12-06T13:00:00Z", sprint=True)]

    # 56 ahead: decided with no sprint left (50), open with one (58)
    note = title_note(2026, 21, [("A", 360), ("B", 304)], season, _upto(21))

    assert note is not None
    assert note.startswith("The 2026 drivers' title is still open: A leads B by 56")
    assert (
        "with 2 races left, where a driver can score at most 58 "
        "more points in total (1 sprint)" in note
    )


def test_after_the_last_race_the_leader_is_champion() -> None:
    note = title_note(
        2026,
        23,
        [("Kimi Antonelli", 440), ("Max Verstappen", 340)],
        SEASON,
        _upto(23),
    )

    assert note == (
        "The 2026 season is over: Kimi Antonelli is the 2026 World Champion."
    )


def test_the_last_rounds_sprint_alone_is_not_the_end() -> None:
    # Standings stored after the last round's sprint, before its Grand Prix
    season = [*SEASON[:3], _round(23, "2026-12-06T13:00:00Z", sprint=True)]

    note = title_note(2026, 23, [("A", 400), ("B", 399)], season, _upto(23, {23}))

    assert note == (
        "The 2026 drivers' title is still open: A leads B by 1 point "
        "with 1 race left, where a driver can score at most 25 "
        "more points in total (no sprints)."
    )


def test_level_on_points_is_said_so() -> None:
    note = title_note(2026, 20, [("A", 300), ("B", 300)], SEASON, _upto(20))

    assert note == (
        "The 2026 drivers' title is still open: A and B are level on 300 points "
        "with 3 races left, where a driver can score at most 75 "
        "more points in total (no sprints)."
    )


def test_standings_stored_after_a_sprint_keep_its_grand_prix_left() -> None:
    # Standings after round 22's sprint, before its race: round 22's race still
    # counts (its sprint is already in the points)
    season = [*SEASON[:2], _round(22, "2026-11-29T16:00:00Z", sprint=True), SEASON[3]]

    note = title_note(2026, 22, [("A", 400), ("B", 340)], season, _upto(22, {22}))

    assert note is not None
    assert (
        "with 2 races left, where a driver can score at most 50 "
        "more points in total (no sprints)" in note
    )
    # Once its Grand Prix result is in, only round 23 is left
    after = title_note(2026, 22, [("A", 400), ("B", 340)], season, _upto(22))
    assert after is not None
    assert "is decided" in after


def test_half_points_keep_their_half() -> None:
    note = title_note(2026, 20, [("A", 312.5), ("B", 300)], SEASON, _upto(20))

    assert note is not None
    assert "by 12.5 points" in note


def test_no_note_without_a_schedule_round_or_a_second_driver() -> None:
    standings = [("A", 402), ("B", 304)]
    assert title_note(2026, 21, standings, [], _upto(21)) is None
    # A schedule that doesn't list the standings' round is stale
    assert title_note(2026, 24, standings, SEASON, _upto(24)) is None
    assert title_note(2026, 21, [("A", 402)], SEASON, _upto(21)) is None


def test_a_round_without_a_result_counts_as_left() -> None:
    # Round 22 postponed past round 23: standings after 23 aren't the end
    note = title_note(2026, 23, [("A", 440), ("B", 340)], SEASON, _upto(23, {22}))

    assert note is not None
    assert "season is over" not in note
    assert (
        "with 1 race left, where a driver can score at most 25 "
        "more points in total (no sprints)" in note
    )


def test_a_postponed_sprint_weekend_keeps_its_sprint() -> None:
    season = [*SEASON[:2], _round(22, "2026-11-29T16:00:00Z", sprint=True), SEASON[3]]

    note = title_note(2026, 23, [("A", 440), ("B", 340)], season, _upto(23, {22}))

    assert note is not None
    assert (
        "with 1 race left, where a driver can score at most 33 "
        "more points in total (1 sprint)" in note
    )


# The teams' title: a line only once it's decided. A team scores at most 43
# a race (a one-two) and 15 a sprint


def test_a_team_lead_bigger_than_a_one_two_in_every_race_left_is_decided() -> None:
    note = team_title_note(
        2026, 21, [("Mercedes", 600), ("Ferrari", 513)], SEASON, _upto(21)
    )

    assert note == (
        "Mercedes have won the 2026 constructors' (teams') title: 87 points clear "
        "of Ferrari with 2 races left, where a team can score at most 86 more points."
    )


def test_a_team_lead_the_points_left_can_close_gets_no_line() -> None:
    # 86 left: a tie at the end goes to countback, which they could lose
    teams = [("Mercedes", 599), ("Ferrari", 513)]
    assert team_title_note(2026, 21, teams, SEASON, _upto(21)) is None


def test_a_sprint_left_adds_a_teams_sprint_points() -> None:
    season = [*SEASON[:3], _round(23, "2026-12-06T13:00:00Z", sprint=True)]

    # 100 clear: decided with no sprint left (86), open with one (101)
    teams = [("Mercedes", 613), ("Ferrari", 513)]
    assert team_title_note(2026, 21, teams, SEASON, _upto(21)) is not None
    assert team_title_note(2026, 21, teams, season, _upto(21)) is None


def test_after_the_last_race_the_leading_team_won_the_title() -> None:
    # Even level on points: the final order has the countback
    for teams in ([("Mercedes", 736), ("Ferrari", 545)], [("A", 500), ("B", 500)]):
        note = team_title_note(2026, 23, teams, SEASON, _upto(23))
        assert note == f"{teams[0][0]} won the 2026 constructors' (teams') title."


def test_a_round_without_a_result_keeps_the_teams_title_open() -> None:
    # Round 22 postponed: standings after 23 aren't the end, and 43 is left
    teams = [("Mercedes", 540), ("Ferrari", 500)]
    assert team_title_note(2026, 23, teams, SEASON, _upto(23, {22})) is None


def test_no_team_line_without_a_schedule_round_or_a_second_team() -> None:
    teams = [("Mercedes", 736), ("Ferrari", 545)]
    assert team_title_note(2026, 23, teams, [], _upto(23)) is None
    assert team_title_note(2026, 24, teams, SEASON, _upto(24)) is None
    assert team_title_note(2026, 23, teams[:1], SEASON, _upto(23)) is None


class _Table:
    """One table query: eq and in filters, order, limit."""

    def __init__(self, rows: list[dict]) -> None:
        self.rows = rows
        self.filters: list[tuple[str, set]] = []
        self.sort: tuple[str, bool] | None = None
        self.most: int | None = None

    def select(self, *_args, **_kwargs) -> "_Table":
        return self

    def eq(self, column: str, value: object) -> "_Table":
        self.filters.append((column, {value}))
        return self

    def in_(self, column: str, values: list) -> "_Table":
        self.filters.append((column, set(values)))
        return self

    def order(self, column: str, desc: bool = False) -> "_Table":
        self.sort = (column, desc)
        return self

    def limit(self, most: int) -> "_Table":
        self.most = most
        return self

    def execute(self) -> MagicMock:
        rows = [r for r in self.rows if all(r.get(c) in v for c, v in self.filters)]
        if self.sort is not None:
            rows.sort(key=lambda r: r[self.sort[0]], reverse=self.sort[1])
        return MagicMock(data=rows[: self.most] if self.most else rows)


class _DB:
    def __init__(self, tables: dict[str, list[dict]]) -> None:
        self.tables = tables

    def table(self, name: str) -> _Table:
        return _Table(self.tables[name])


class _BrokenDB(_DB):
    """Every read of the ``broken`` table times out."""

    def __init__(self, tables: dict[str, list[dict]], broken: str) -> None:
        super().__init__(tables)
        self.broken = broken

    def table(self, name: str) -> _Table:
        if name == self.broken:
            raise RuntimeError("PostgREST timed out")
        return super().table(name)


def _chat_db(
    results: set[int] | None = None,
    wins: int = 21,
    extra_round: bool = False,
    broken: str | None = None,
    teams: list[tuple[str, float, int]] | None = None,
    after_round: int = 21,
    teams_round: int | None = None,
) -> _DB:
    """2026 after round ``after_round`` (21, Las Vegas, unless given): 25
    drivers, 402 to 304 at the top. The races table holds rounds 1 to 23 (24
    with ``extra_round``); ``results`` are the rounds with a stored winner (1 to
    21 unless given); the leading driver holds all ``wins``. ``teams`` are the
    constructors' standings, (name, points, wins) in order, after
    ``teams_round`` (``after_round`` unless given); none unless given. Reads of the
    ``broken`` table fail."""
    points = [402, 304, *range(250, 0, -11)][:25]
    points += [0] * (25 - len(points))
    standings = [
        {
            "type": "driver",
            "season": 2026,
            "round": after_round,
            "entity_id": i,
            "position": i,
            "points": pts,
            "wins": wins if i == 1 else 0,
        }
        for i, pts in enumerate(points, start=1)
    ]
    standings += [
        {
            "type": "constructor",
            "season": 2026,
            "round": after_round if teams_round is None else teams_round,
            "entity_id": 100 + i,
            "position": i,
            "points": pts,
            "wins": team_wins,
        }
        for i, (_name, pts, team_wins) in enumerate(teams or [], start=1)
    ]
    rounds = range(1, 25 if extra_round else 24)
    won = _upto(21) if results is None else results
    tables = {
        "standings": standings,
        "drivers": [
            {"id": i, "forename": "Driver", "surname": str(i), "code": None}
            for i in range(1, 26)
        ],
        "constructors": [
            {"id": 100 + i, "name": name}
            for i, (name, _pts, _wins) in enumerate(teams or [], start=1)
        ],
        "races": [{"id": 149 + rnd, "season": 2026, "round": rnd} for rnd in rounds],
        "race_results": [
            {"id": rnd, "race_id": 149 + rnd, "position": 1} for rnd in sorted(won)
        ],
    }
    return _BrokenDB(tables, broken) if broken else _DB(tables)


def test_the_chat_sees_every_driver_and_the_title_note() -> None:
    context = chat_route._fetch_current_standings_sync(_chat_db())

    lines = context.splitlines()
    # Labelled, now that the constructors' block follows it
    assert lines[0] == "Drivers' standings, Season 2026, Round 21:"
    assert len(lines) == 1 + 25 + 1
    assert lines[25].startswith("P25. Driver 25")
    # The shipped 2026 schedule: Qatar and Abu Dhabi left, neither a sprint
    assert lines[-1] == (
        "The 2026 drivers' title is decided: Driver 1 leads Driver 2 by 98 points "
        "with 2 races left, where a driver can score at most 50 "
        "more points in total (no sprints), "
        "so Driver 1 is the 2026 World Champion."
    )


def test_standings_without_their_grand_prix_count_it_as_left() -> None:
    context = chat_route._fetch_current_standings_sync(
        _chat_db(results=_upto(20), wins=20)
    )

    assert (
        "by 98 points with 3 races left, where a driver can score at most 75 "
        "more points in total" in context
    )


def test_a_stored_result_the_standings_lack_still_counts_as_left() -> None:
    # Round 21's winner is stored, but the standings are still the ones after
    # its sprint: one win short of the 21 Grands Prix stored
    context = chat_route._fetch_current_standings_sync(_chat_db(wins=20))

    assert (
        "by 98 points with 3 races left, where a driver can score at most 75 "
        "more points in total" in context
    )


def test_an_earlier_round_without_a_result_counts_as_left() -> None:
    # Round 5 (a sprint weekend in 2026) has no stored winner
    context = chat_route._fetch_current_standings_sync(
        _chat_db(results=_upto(21, {5}), wins=21)
    )

    assert (
        "with 3 races left, where a driver can score at most 83 "
        "more points in total (1 sprint)" in context
    )


def test_no_note_when_the_races_table_lists_a_round_the_schedule_does_not() -> None:
    context = chat_route._fetch_current_standings_sync(_chat_db(extra_round=True))

    lines = context.splitlines()
    assert len(lines) == 1 + 25
    assert "title" not in context


def test_a_failed_race_read_skips_only_the_note(caplog) -> None:
    context = chat_route._fetch_current_standings_sync(_chat_db(broken="race_results"))

    assert context is not None
    assert len(context.splitlines()) == 1 + 25
    assert "Title note skipped for 2026 round 21" in caplog.text


# The constructors' standings after the drivers', for "Who won the teams' title?"

TEAMS = [("Mercedes", 600, 12), ("Ferrari", 400, 5), ("Red Bull", 380, 4)]


def test_the_chat_sees_the_constructors_after_the_drivers() -> None:
    context = chat_route._fetch_current_standings_sync(_chat_db(teams=TEAMS))

    lines = context.splitlines()
    # The drivers' block and its note come first, as before
    assert (
        lines[:27] == chat_route._fetch_current_standings_sync(_chat_db()).splitlines()
    )
    assert lines[27:] == [
        "Constructors' standings, Season 2026, Round 21:",
        "P1. Mercedes — 600 pts (12 wins)",
        "P2. Ferrari — 400 pts (5 wins)",
        "P3. Red Bull — 380 pts (4 wins)",
        "Mercedes have won the 2026 constructors' (teams') title: 200 points clear "
        "of Ferrari with 2 races left, where a team can score at most 86 more points.",
    ]


def test_an_open_teams_title_lists_the_teams_alone() -> None:
    teams = [("Mercedes", 450, 12), ("Ferrari", 400, 5), ("Red Bull", 380, 4)]
    context = chat_route._fetch_current_standings_sync(_chat_db(teams=teams))

    lines = context.splitlines()
    assert lines[27] == "Constructors' standings, Season 2026, Round 21:"
    assert lines[-1] == "P3. Red Bull — 380 pts (4 wins)"
    assert "teams') title" not in context


def test_after_the_last_race_the_chat_names_both_champions() -> None:
    teams = [("Mercedes", 736, 13), ("Ferrari", 545, 6), ("Red Bull", 485, 4)]
    context = chat_route._fetch_current_standings_sync(
        _chat_db(results=_upto(23), wins=23, teams=teams, after_round=23)
    )

    assert "The 2026 season is over: Driver 1 is the 2026 World Champion." in context
    assert context.splitlines()[-1] == (
        "Mercedes won the 2026 constructors' (teams') title."
    )


def test_team_standings_missing_their_second_place_name_no_champion() -> None:
    # The refresh stores standings with the teams it knows: without P2's row,
    # P3's points would read as the runner-up's and overstate the lead
    teams = [("Mercedes", 450, 12), ("Ferrari", 440, 5), ("Red Bull", 300, 4)]
    db = _chat_db(teams=teams)
    db.tables["standings"] = [
        r
        for r in db.tables["standings"]
        if not (r["type"] == "constructor" and r["position"] == 2)
    ]
    context = chat_route._fetch_current_standings_sync(db)

    assert context.splitlines()[-2:] == [
        "P1. Mercedes — 450 pts (12 wins)",
        "P3. Red Bull — 300 pts (4 wins)",
    ]
    assert "teams') title" not in context


def test_a_team_without_a_name_crowns_no_one() -> None:
    # A partial read of the constructors' names lists the row as "?": never
    # "? won the 2026 constructors' (teams') title."
    teams = [("Mercedes", 736, 13), ("Ferrari", 545, 6), ("Red Bull", 485, 4)]
    db = _chat_db(results=_upto(23), wins=23, teams=teams, after_round=23)
    db.tables["constructors"] = [
        t for t in db.tables["constructors"] if t["name"] != "Mercedes"
    ]
    context = chat_route._fetch_current_standings_sync(db)

    assert "P1. ? — 736 pts (13 wins)" in context
    assert "teams') title" not in context


def test_team_standings_a_win_short_keep_their_grand_prix_left() -> None:
    # The refresh stores each kind on its own: the drivers' standings hold round
    # 23's Grand Prix, the teams' (one win short of the 23 stored) don't yet
    teams = [("Mercedes", 700, 12), ("Ferrari", 545, 6), ("Red Bull", 485, 4)]
    context = chat_route._fetch_current_standings_sync(
        _chat_db(results=_upto(23), wins=23, teams=teams, after_round=23)
    )

    assert "The 2026 season is over: Driver 1 is the 2026 World Champion." in context
    assert context.splitlines()[-1] == (
        "Mercedes have won the 2026 constructors' (teams') title: 155 points clear "
        "of Ferrari with 1 race left, where a team can score at most 43 more points."
    )


def test_team_standings_from_another_round_are_left_out() -> None:
    # The teams' standings still trail the drivers' by a round
    context = chat_route._fetch_current_standings_sync(
        _chat_db(teams=TEAMS, teams_round=20)
    )

    assert "Constructors'" not in context
    assert len(context.splitlines()) == 1 + 25 + 1


def test_a_failed_constructors_read_keeps_the_drivers_block(caplog) -> None:
    context = chat_route._fetch_current_standings_sync(
        _chat_db(teams=TEAMS, broken="constructors")
    )

    assert context == chat_route._fetch_current_standings_sync(_chat_db())
    assert "Constructors' standings skipped for 2026 round 21" in caplog.text


def test_a_failed_race_read_still_lists_the_teams(caplog) -> None:
    context = chat_route._fetch_current_standings_sync(
        _chat_db(teams=TEAMS, broken="race_results")
    )

    lines = context.splitlines()
    assert len(lines) == 1 + 25 + 1 + 3
    assert lines[26] == "Constructors' standings, Season 2026, Round 21:"
    assert "title" not in context
    assert "Title note skipped for 2026 round 21" in caplog.text
