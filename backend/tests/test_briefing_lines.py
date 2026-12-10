"""The briefing's lines and chips for each view (brief 001), on fixed data."""

import re
import zoneinfo
from dataclasses import replace
from datetime import datetime

import pytest

from app.briefing.clock import Session, View
from app.briefing.lines import (
    CALL_MAX,
    WIDE_CALL_MAX,
    Briefing,
    Climber,
    Driver,
    LastYear,
    LatestRace,
    Line,
    Placed,
    RaceInfo,
    Reigning,
    Retired,
    Snapshot,
    Team,
    build_briefing,
    fit_call,
    reader_zone,
    when,
)


def _utc(text: str) -> datetime:
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


# The approved mockup's data after round 20 of 2026 (home-2026-r20.json)
STANDINGS = (
    Driver("ANT", "Antonelli", "Mercedes", 390, 9),
    Driver("VER", "Verstappen", "Red Bull", 279, 3),
    Driver("RUS", "Russell", "Mercedes", 262, 3),
    Driver("HAM", "Hamilton", "Ferrari", 261, 1),
    Driver("LEC", "Leclerc", "Ferrari", 249, 1),
    Driver("NOR", "Norris", "McLaren", 246, 3),
    Driver("PIA", "Piastri", "McLaren", 152, 0),
    Driver("HAD", "Hadjar", "Red Bull", 122, 0),
)
CONSTRUCTORS = (
    Team("Mercedes", "mercedes", 652),
    Team("Ferrari", "ferrari", 510),
    Team("Red Bull", "red_bull", 415),
    Team("McLaren", "mclaren", 398),
    Team("RB", "rb", 114),
)
VEGAS = RaceInfo(
    2026,
    21,
    "Las Vegas Grand Prix",
    _utc("2026-11-22T04:00Z"),
    circuit="Las Vegas Strip Street Circuit",
    locality="Las Vegas",
    sessions=(
        Session("practice_1", _utc("2026-11-20T00:30Z")),
        Session("practice_2", _utc("2026-11-20T04:00Z")),
        Session("practice_3", _utc("2026-11-21T00:30Z")),
        Session("qualifying", _utc("2026-11-21T04:00Z")),
        Session("race", _utc("2026-11-22T04:00Z")),
    ),
)
QATAR = RaceInfo(
    2026,
    22,
    "Qatar Grand Prix",
    _utc("2026-11-29T16:00Z"),
    circuit="Lusail International Circuit",
    locality="Lusail",
)
ABU_DHABI = RaceInfo(
    2026,
    23,
    "Abu Dhabi Grand Prix",
    _utc("2026-12-06T13:00Z"),
    circuit="Yas Marina Circuit",
    locality="Abu Dhabi",
)
OPENER_2027 = RaceInfo(
    2027,
    1,
    "Australian Grand Prix",
    _utc("2027-03-07T04:00Z"),
    circuit="Albert Park Grand Prix Circuit",
    locality="Melbourne",
)
VEGAS_2025 = LastYear(
    2025,
    22,
    (
        Placed("VER", "Verstappen", "Red Bull", 2),
        Placed("RUS", "Russell", "Mercedes", 4),
        Placed("ANT", "Antonelli", "Mercedes", 17),
    ),
    pole="Norris",
)

RACE_WEEK_VEGAS = Snapshot(
    season=2026,
    after_round=20,
    rounds=23,
    standings=STANDINGS,
    constructors=CONSTRUCTORS,
    remaining=(VEGAS, QATAR, ABU_DHABI),
    next_race=VEGAS,
    last_year=VEGAS_2025,
)
AFTER_VEGAS = Snapshot(
    season=2026,
    after_round=21,
    rounds=23,
    standings=STANDINGS,
    constructors=CONSTRUCTORS,
    remaining=(QATAR, ABU_DHABI),
    next_race=QATAR,
    latest=LatestRace(
        VEGAS,
        (
            Placed("ANT", "Antonelli", "Mercedes", 3),
            Placed("VER", "Verstappen", "Red Bull", 1),
            Placed("RUS", "Russell", "Mercedes", 5),
        ),
        points_this_round={"ANT": 25, "VER": 18, "RUS": 15},
        climber=Climber("HAD", "Hadjar", "Red Bull", 16, 6, 10),
        retired=(
            Retired("PER", "Pérez", "Cadillac F1 Team", 17),
            Retired("LIN", "Lindblad", "RB F1 Team", 19),
        ),
        laps=50,
    ),
)
# Race week with the title open: nobody else can reach second, and the teams'
# title is open too
RACE_WEEK_OPEN = replace(
    RACE_WEEK_VEGAS,
    standings=(
        replace(STANDINGS[0], points=300),
        STANDINGS[1],
        replace(STANDINGS[2], points=200),
    ),
    constructors=(CONSTRUCTORS[0], replace(CONSTRUCTORS[1], points=600)),
)
SEASON_OVER = Snapshot(
    season=2026,
    after_round=23,
    rounds=23,
    standings=STANDINGS,
    constructors=CONSTRUCTORS,
    remaining=(),
    last_race=ABU_DHABI,
)
OPENER_WEEK = Snapshot(
    season=2027,
    after_round=0,
    rounds=24,
    standings=(),
    constructors=(),
    remaining=(OPENER_2027,),
    next_race=OPENER_2027,
    reigning=Reigning(2026, STANDINGS[0], CONSTRUCTORS[0]),
)


def _tags(b: Briefing) -> list[str]:
    return [line.tag for line in b.lines]


def _calls(b: Briefing) -> list[str]:
    return [line.call for line in b.lines]


# ── Race week ────────────────────────────────────────────────────


def test_race_week_with_the_title_decided_reads_like_the_mockup() -> None:
    b = build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, "UTC")

    assert _tags(b) == ["RACE WEEK", "TITLE", "SECOND PLACE", "TEAMS", "LAST YEAR"]
    assert _calls(b) == [
        "Race week: Las Vegas, round 21 of 23.",
        "Antonelli is champion: 111 points clear.",
        "Second is open: Verstappen 279, Russell 262.",
        "Mercedes have the teams' title: 142 clear.",
        "Last year here: Verstappen won from 2nd on the grid.",
    ]
    details = [line.detail for line in b.lines]
    assert details[0] == (
        "The Las Vegas Strip Street Circuit. Practice 1 is Fri 20 Nov, 12:30 am "
        "UTC; qualifying Sat 21 Nov, 4:00 am UTC; lights out Sun 22 Nov, 4:00 am UTC."
    )
    assert details[1] == (
        "Three races are left, worth 75 points at most with no sprints, so the lead "
        "can't be caught. Antonelli has 9 wins this year."
    )
    assert details[2] == (
        "Hamilton has 261, Leclerc 249 and Norris 246. With 75 points left, all "
        "five can still finish second."
    )
    assert details[3] == (
        "Constructors' points: Mercedes 652, Ferrari 510, Red Bull 415 and McLaren "
        "398. With 129 left at most, Mercedes can't be caught; Ferrari, Red Bull "
        "and McLaren can all still finish second."
    )
    assert details[4] == (
        "Las Vegas 2025, round 22: Verstappen won from 2nd on the grid, with "
        "Russell second and Antonelli third. Norris started on pole."
    )
    assert [line.drivers for line in b.lines] == [
        (),
        ("ANT",),
        ("VER", "RUS"),
        (),
        ("VER",),
    ]
    assert b.lines[3].team_id == "mercedes"
    # The title is decided, so the chip asks how he won it, not who can catch him
    assert b.chips == (
        "When does the race start?",
        "How did Antonelli win the 2026 title?",
        "Who's fighting for second?",
        "Who won here last year?",
    )


def test_race_week_with_the_title_open() -> None:
    b = build_briefing(View.RACE_WEEK, RACE_WEEK_OPEN, "UTC")
    decided = build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, "UTC")

    # No SECOND PLACE (only Verstappen can finish second) and no TEAMS line
    assert _tags(b) == ["RACE WEEK", "TITLE", "LAST YEAR"]
    assert _calls(b) == [
        "Race week: Las Vegas, round 21 of 23.",
        "Antonelli leads by 21, with 75 left.",
        "Last year here: Verstappen won from 2nd on the grid.",
    ]
    assert [line.detail for line in b.lines] == [
        decided.lines[0].detail,
        "Antonelli has 300 points and 9 wins.",
        decided.lines[4].detail,
    ]
    assert [line.drivers for line in b.lines] == [(), ("ANT",), ("VER",)]
    # The brief's four race-week chips stay, second place included: the
    # engineer can say nobody else can reach it. Only the title chip differs
    # from the decided week's, since the title is still open
    assert b.chips == (
        "When does the race start?",
        "Can anyone catch Antonelli?",
        *decided.chips[2:],
    )


def test_race_week_shows_no_fight_for_second_while_the_title_is_open() -> None:
    # The round-20 standings with only the leader's points changed: Russell,
    # Hamilton, Leclerc and Norris could still win the title, and Antonelli
    # could still finish second, so nobody is shown fighting for second
    standings = (replace(STANDINGS[0], points=300), *STANDINGS[1:])
    b = build_briefing(
        View.RACE_WEEK, replace(RACE_WEEK_VEGAS, standings=standings), "UTC"
    )

    assert _tags(b) == ["RACE WEEK", "TITLE", "TEAMS", "LAST YEAR"]
    assert b.lines[1].call == "Antonelli leads by 21, with 75 left."


def test_a_view_given_as_its_plain_value_works_and_an_unknown_one_is_refused() -> None:
    by_value = build_briefing("race_week", RACE_WEEK_VEGAS, "UTC")

    assert by_value == build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, "UTC")
    with pytest.raises(ValueError, match="season_over"):
        build_briefing("season_over", RACE_WEEK_VEGAS, "UTC")


def test_race_week_without_a_town_names_the_race_not_its_adjective() -> None:
    snap = replace(RACE_WEEK_VEGAS, next_race=replace(VEGAS, locality=""))
    b = build_briefing(View.RACE_WEEK, snap, "UTC")
    assert b.lines[0].call == "Race week: Las Vegas Grand Prix, round 21 of 23."
    assert b.lines[-1].detail.startswith("Las Vegas Grand Prix 2025, round 22:")


def test_the_run_up_names_the_qualifying_session_not_sprint_qualifying() -> None:
    sprint_weekend = replace(
        QATAR,
        sprint=True,
        sessions=(
            Session("practice_1", _utc("2026-11-27T13:30Z")),
            Session("sprint_qualifying", _utc("2026-11-27T17:30Z")),
            Session("sprint", _utc("2026-11-28T14:00Z")),
            Session("qualifying", _utc("2026-11-28T18:00Z")),
            Session("race", QATAR.start),
        ),
    )
    snap = replace(RACE_WEEK_VEGAS, next_race=sprint_weekend, last_year=None)
    detail = build_briefing(View.RACE_WEEK, snap, "UTC").lines[0].detail
    assert "qualifying Sat 28 Nov, 6:00 pm UTC" in detail
    assert detail.startswith("The Lusail International Circuit. Practice 1 is Fri")


def test_two_teams_left_for_second_read_as_both() -> None:
    teams = (*CONSTRUCTORS[:3], replace(CONSTRUCTORS[3], points=300), CONSTRUCTORS[4])
    snap = replace(RACE_WEEK_VEGAS, constructors=teams)
    detail = build_briefing(View.RACE_WEEK, snap, "UTC").lines[3].detail
    assert detail.endswith(
        "Mercedes can't be caught; Ferrari and Red Bull can both still finish second."
    )


def test_last_year_from_pole_doesnt_name_the_polesitter_twice() -> None:
    podium = (replace(VEGAS_2025.podium[0], grid=1), *VEGAS_2025.podium[1:])
    from_pole = replace(VEGAS_2025, podium=podium, pole="Verstappen")
    snap = replace(RACE_WEEK_VEGAS, last_year=from_pole)
    line = build_briefing(View.RACE_WEEK, snap, "UTC").lines[-1]
    assert line.call == "Last year here: Verstappen won from pole."
    assert line.detail == (
        "Las Vegas 2025, round 22: Verstappen won from pole, with Russell second "
        "and Antonelli third."
    )


def test_race_week_before_a_seasons_first_result() -> None:
    b = build_briefing(View.RACE_WEEK, OPENER_WEEK, "UTC")

    assert _tags(b) == ["RACE WEEK", "TITLE", "TEAMS"]
    assert _calls(b) == [
        "Race week: Melbourne, round 1 of 24.",
        "Antonelli is the reigning champion.",
        "Mercedes are the reigning team champions.",
    ]
    assert b.lines[1].detail == (
        "Antonelli won the 2026 title with 390 points and 9 wins. No 2027 race has a "
        "result yet."
    )
    assert b.chips == (
        "When does the race start?",
        "How did Antonelli win the 2026 title?",
        "Who won the 2026 teams' title?",
        "Who won here last year?",
    )


# ── After a race ─────────────────────────────────────────────────


def test_after_a_race_names_the_teams_champion_once_that_title_is_decided() -> None:
    # The after-race lines carry no TEAMS line, so the page's constructors'
    # table takes its CHAMPION badge from this: 142 clear with 2 races left
    after = build_briefing(View.AFTER_RACE, AFTER_VEGAS, "UTC")
    assert after.teams_champion == "mercedes"
    near = (Team("Mercedes", "mercedes", 652), Team("Ferrari", "ferrari", 640))
    close = replace(AFTER_VEGAS, constructors=near + CONSTRUCTORS[2:])
    assert build_briefing(View.AFTER_RACE, close, "UTC").teams_champion is None
    # The same fact race week's TEAMS line tells
    week = build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, "UTC")
    assert week.teams_champion == "mercedes"


def test_after_a_race_reads_the_title_the_climber_and_who_retired() -> None:
    # The podium is in the page's hero and the next race in its own panel, so
    # the lines say what no panel shows (his answer, Dec 2)
    b = build_briefing(View.AFTER_RACE, AFTER_VEGAS, "UTC")

    assert _tags(b) == ["TITLE", "CLIMBER", "OUT"]
    assert _calls(b) == [
        "Antonelli is champion: 111 points clear.",
        "Hadjar gained the most places: 16th on the grid to 6th.",
        "Pérez retired after 17 laps, Lindblad after 19.",
    ]
    assert b.lines[0].detail == (
        "Antonelli scored 25 points in Las Vegas and has 390. Two races are left, "
        "worth 50 points at most with no sprints, so the lead can't be caught."
    )
    assert b.lines[1].detail == (
        "Hadjar started from 16th on the grid and finished 6th for Red Bull, up 10 "
        "places."
    )
    assert b.lines[1].drivers == ("HAD",)
    assert b.lines[2].detail == (
        "Retired in Las Vegas: Pérez (Cadillac F1 Team) after 17 of 50 laps and "
        "Lindblad (RB F1 Team) after 19."
    )
    assert (b.lines[2].icon, b.lines[2].drivers) == ("out", ())
    # The chat gets a chip's text alone, so each race chip names the season and
    # the race in full: "Who won in Las Vegas?" left the season open, and "Who
    # gained the most places?" the race (post-finale audit, Dec 8)
    assert b.chips == (
        "Who won the 2026 Las Vegas Grand Prix?",
        "Who scored points in the 2026 Las Vegas Grand Prix?",
        "Who gained the most places in the 2026 Las Vegas Grand Prix?",
        "When's the next race?",
    )


def test_every_name_up_to_three_retirements_then_the_count() -> None:
    def out(*names: str) -> str:
        retired = tuple(
            Retired(n[:3].upper(), n, "Aston Martin", 10 * (i + 1))
            for i, n in enumerate(names)
        )
        latest = replace(AFTER_VEGAS.latest, retired=retired)
        snap = replace(AFTER_VEGAS, latest=latest)
        return build_briefing(View.AFTER_RACE, snap, "UTC").lines[-1].call

    assert out() == "No retirements in Las Vegas."
    assert out("Stroll") == "Stroll retired after 10 laps."
    assert out("Lindblad", "Stroll", "Alonso") == (
        "Lindblad retired after 10 laps, Stroll after 20, Alonso after 30."
    )
    assert out("Lindblad", "Stroll", "Alonso", "Ocon") == "4 retirements in Las Vegas."


def test_one_lap_reads_in_the_singular_and_no_data_gives_no_out_line() -> None:
    latest = replace(
        AFTER_VEGAS.latest, retired=(Retired("ALO", "Alonso", "Aston Martin", 1),)
    )
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    assert b.lines[-1].call == "Alonso retired after 1 lap."

    # Results with no position text can't tell a retirement from a finish
    unknown = replace(AFTER_VEGAS.latest, retired=None, climber=None)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=unknown), "UTC")
    assert _tags(b) == ["TITLE"]


def _out(*retired: Retired, laps: int | None = 50) -> Line:
    """The OUT line after Las Vegas with these retirements and race distance."""
    latest = replace(AFTER_VEGAS.latest, retired=retired, laps=laps)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    return b.lines[-1]


LIN_0 = Retired("LIN", "Lindblad", "RB F1 Team", 0)


def test_a_retirement_before_a_lap_is_done_reads_as_lap_1() -> None:
    # "Lindblad retired after 0 laps" read like a bug on the live page after
    # Abu Dhabi (post-finale audit, Dec 8): out before a lap is done is out on
    # lap 1
    alone = _out(LIN_0)
    assert alone.call == "Lindblad retired on lap 1."
    assert alone.detail == (
        "Retired in Las Vegas: Lindblad (RB F1 Team) on lap 1 of 50."
    )
    # Without the race's distance the detail just says the lap
    assert _out(LIN_0, laps=None).detail == (
        "Retired in Las Vegas: Lindblad (RB F1 Team) on lap 1."
    )


def test_after_a_lap_1_retirement_the_others_read_as_before() -> None:
    # Only the first out's words change: "after 23 laps" for the next one would
    # cost a long call its names (fit_call's 72 characters)
    out = _out(
        LIN_0,
        Retired("BOT", "Bottas", "Cadillac F1 Team", 23),
        Retired("BOR", "Bortoleto", "Audi", 36),
        laps=58,
    )
    assert out.call == (
        "Lindblad retired on lap 1, Bottas after 23, Bortoleto after 36."
    )
    assert out.detail == (
        "Retired in Las Vegas: Lindblad (RB F1 Team) on lap 1 of 58, Bottas "
        "(Cadillac F1 Team) after 23 and Bortoleto (Audi) after 36."
    )


def test_two_out_on_lap_1_both_read_as_lap_1() -> None:
    # A first-corner crash: retirements come first out first, so both lead
    out = _out(
        LIN_0,
        Retired("STR", "Stroll", "Aston Martin", 0),
        Retired("ALO", "Alonso", "Aston Martin", 1),
    )
    assert out.call == "Lindblad retired on lap 1, Stroll on lap 1, Alonso after 1."
    assert out.detail == (
        "Retired in Las Vegas: Lindblad (RB F1 Team) on lap 1 of 50, Stroll "
        "(Aston Martin) on lap 1 and Alonso (Aston Martin) after 1."
    )


def test_after_a_race_without_its_points_drops_the_points_scored() -> None:
    latest = replace(AFTER_VEGAS.latest, points_this_round=None)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    base = build_briefing(View.AFTER_RACE, AFTER_VEGAS, "UTC")

    assert _calls(b) == _calls(base)
    assert b.lines[0].detail == (
        "Two races are left, worth 50 points at most with no sprints, so the lead "
        "can't be caught."
    )
    assert [x.detail for i, x in enumerate(b.lines) if i != 0] == [
        x.detail for i, x in enumerate(base.lines) if i != 0
    ]
    assert b.chips == base.chips


def test_after_a_race_asks_about_its_biggest_moment_when_the_data_has_one() -> None:
    moment = "When did the safety car come out?"
    latest = replace(AFTER_VEGAS.latest, biggest_moment=moment)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    # The chat gets a question's text alone, so the moment's question names the race too
    assert b.chips == (
        "Who won the 2026 Las Vegas Grand Prix?",
        "Who scored points in the 2026 Las Vegas Grand Prix?",
        "When did the safety car come out in the 2026 Las Vegas Grand Prix?",
        "When's the next race?",
    )
    assert _calls(b) == _calls(build_briefing(View.AFTER_RACE, AFTER_VEGAS, "UTC"))


def test_a_moment_question_that_names_the_race_already_is_asked_as_it_is() -> None:
    moment = "Why was the 2026 Las Vegas Grand Prix red-flagged?"
    latest = replace(AFTER_VEGAS.latest, biggest_moment=moment)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    assert b.chips[2] == moment


BRITISH = RaceInfo(
    2026,
    12,
    "British Grand Prix",
    _utc("2026-07-05T14:00Z"),
    circuit="Silverstone Circuit",
    locality="Silverstone",
)


def test_a_race_named_for_its_country_is_placed_by_its_town() -> None:
    latest = replace(AFTER_VEGAS.latest, race=BRITISH)
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    assert b.lines[0].detail.startswith("Antonelli scored 25 points in Silverstone")
    assert b.lines[2].detail.startswith("Retired in Silverstone: Pérez")
    # The chip names the race in full, town or not
    assert b.chips[0] == "Who won the 2026 British Grand Prix?"

    no_town = replace(latest, race=replace(BRITISH, locality=""))
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=no_town), "UTC")
    assert b.lines[0].detail.startswith("Antonelli scored 25 points at the British")
    assert b.lines[2].detail.startswith("Retired at the British Grand Prix: Pérez")
    assert b.chips[0] == "Who won the 2026 British Grand Prix?"
    texts = [t for x in b.lines for t in (x.call, x.detail)] + list(b.chips)
    assert not [t for t in texts if re.search(r"\bBritish\b(?! Grand Prix)", t)]


def test_a_climber_from_the_pit_lane_reads_as_the_pit_lane() -> None:
    # floor-ok: the after-race view lost its podium and next-race lines (Dec 2)
    latest = replace(
        AFTER_VEGAS.latest, climber=Climber("LEC", "Leclerc", "Ferrari", 0, 9, 13)
    )
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    assert b.lines[1].call == "Leclerc gained the most places: pit lane to 9th."
    assert b.lines[1].detail == (
        "Leclerc started from the pit lane and finished 9th for Ferrari, up 13 places."
    )

    one = replace(latest, climber=Climber("LEC", "Leclerc", "Ferrari", 10, 9, 1))
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=one), "UTC")
    assert b.lines[1].detail.endswith("up 1 place.")


def test_a_climber_on_the_podium_is_left_to_the_hero() -> None:
    # The hero's podium says where each of the three started, so a climber
    # among them gets no line (2025-26: 7 of 46 races)
    latest = replace(
        AFTER_VEGAS.latest, climber=Climber("RUS", "Russell", "Mercedes", 5, 3, 2)
    )
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=latest), "UTC")
    assert _tags(b) == ["TITLE", "OUT"]

    fourth = replace(latest, climber=Climber("LEC", "Leclerc", "Ferrari", 12, 4, 8))
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, latest=fourth), "UTC")
    assert _tags(b) == ["TITLE", "CLIMBER", "OUT"]


def test_after_the_last_race_with_no_later_race_in_the_data() -> None:
    latest = replace(AFTER_VEGAS.latest, race=ABU_DHABI)
    snap = replace(
        AFTER_VEGAS, after_round=23, remaining=(), next_race=None, latest=latest
    )
    b = build_briefing(View.AFTER_RACE, snap, "UTC")

    # No next-race line: the page's next-race panel says when 2027's dates are due
    assert _tags(b) == ["TITLE", "CLIMBER", "OUT"]
    assert b.lines[0].call == "Antonelli is champion: 111 points clear."
    # No later race in the data, so the chat couldn't say when the next one
    # is: the last chip asks how the title was won, named in full
    assert b.chips == (
        "Who won the 2026 Abu Dhabi Grand Prix?",
        "Who scored points in the 2026 Abu Dhabi Grand Prix?",
        "Who gained the most places in the 2026 Abu Dhabi Grand Prix?",
        "How did Antonelli win the 2026 title?",
    )
    assert b.lines[0].detail == (
        "Antonelli scored 25 points in Abu Dhabi and has 390. "
        "That was the season's last race."
    )
    # With 2027's opener in the data, the next race is a fair question again
    opener_in = build_briefing(
        View.AFTER_RACE, replace(snap, next_race=OPENER_2027), "UTC"
    )
    assert opener_in.chips[-1] == "When's the next race?"
    # A title the data can't call yet (a race left without a result) keeps it too
    close = (replace(STANDINGS[0], points=300), *STANDINGS[1:])
    undecided = build_briefing(
        View.AFTER_RACE, replace(snap, standings=close, remaining=(QATAR,)), "UTC"
    )
    assert undecided.chips[-1] == "When's the next race?"


def test_one_win_or_one_point_reads_in_the_singular() -> None:
    early = (
        Driver("ANT", "Antonelli", "Mercedes", 25, 1),
        Driver("VER", "Verstappen", "Red Bull", 18, 0),
        Driver("RUS", "Russell", "Mercedes", 15, 0),
    )
    week_snap = replace(RACE_WEEK_VEGAS, standings=early, after_round=1)
    week = build_briefing(View.RACE_WEEK, week_snap, "UTC")
    close = (
        replace(STANDINGS[0], points=300, wins=1),
        replace(STANDINGS[1], points=299),
        replace(STANDINGS[2], points=298),
        *STANDINGS[3:],
    )
    latest = replace(AFTER_VEGAS.latest, race=ABU_DHABI, points_this_round={"ANT": 1})
    final = replace(
        AFTER_VEGAS,
        after_round=23,
        remaining=(),
        next_race=None,
        latest=latest,
        standings=close,
    )
    after = build_briefing(View.AFTER_RACE, final, "UTC")
    off = build_briefing(View.OFF_SEASON, replace(SEASON_OVER, standings=close), "UTC")

    assert week.lines[1].detail == "Antonelli has 25 points and 1 win."
    assert after.lines[0].call == "Antonelli is champion: 1 point clear."
    assert after.lines[0].detail.startswith("Antonelli scored 1 point in Abu Dhabi")
    assert off.lines[0].detail.startswith("Antonelli has 1 win and 300 points after")
    texts = [
        text
        for b in (week, after, off)
        for line in b.lines
        for text in (line.call, line.detail)
    ]
    assert [t for t in texts if re.search(r"\b1 (wins|points)\b", t)] == []


def test_race_week_refuses_a_snapshot_from_another_season() -> None:
    # Race week before the 2027 opener counts 2027's rounds and title, so a
    # 2026 snapshot would read "round 1 of 23" and crown 2026's leader
    snap = replace(RACE_WEEK_VEGAS, next_race=OPENER_2027)

    with pytest.raises(ValueError, match="needs the 2027 snapshot, not 2026's"):
        build_briefing(View.RACE_WEEK, snap, "UTC")


def test_a_title_still_open_after_a_race_reads_the_lead() -> None:
    close = (replace(STANDINGS[0], points=300), *STANDINGS[1:])
    b = build_briefing(View.AFTER_RACE, replace(AFTER_VEGAS, standings=close), "UTC")
    assert _tags(b) == ["TITLE", "CLIMBER", "OUT"]
    assert b.lines[0].call.startswith("Antonelli leads by ")
    assert b.lines[0].call.endswith(", with 50 left.")


# ── Off-season ───────────────────────────────────────────────────


def test_the_off_season_with_no_next_season_in_the_data() -> None:
    b = build_briefing(View.OFF_SEASON, SEASON_OVER, "UTC")

    assert _tags(b) == ["CHAMPION", "SECOND PLACE", "TEAMS", "NEXT SEASON"]
    assert _calls(b) == [
        "Antonelli is the 2026 champion.",
        "Verstappen is second, 17 ahead of Russell.",
        "Mercedes won the teams' title: 652 points.",
        "2027's dates aren't in my data yet. I'll brief you.",
    ]
    assert b.lines[0].detail == (
        "Antonelli has 9 wins and 390 points after round 23, 111 clear of Verstappen."
    )
    assert b.lines[1].detail == "Verstappen has 279, Russell 262 and Hamilton 261."
    assert b.lines[2].detail == (
        "Ferrari have 510, Red Bull 415 and McLaren 398, after round 23."
    )
    # The chat gets a chip's text alone, so the title chip names the season
    # and the title in full, as the opener's chip names last season's. With
    # no 2027 race in the data, the chat couldn't say when 2027 starts, so the
    # last chip asks about the season's last race, named in full too
    assert b.chips == (
        "How did Antonelli win the 2026 title?",
        "Who's second overall?",
        "Who won the 2026 teams' title?",
        "Who won the 2026 Abu Dhabi Grand Prix?",
    )


def test_the_off_season_asks_when_next_season_starts_only_once_its_in_the_data() -> (
    None
):
    opener_in = build_briefing(
        View.OFF_SEASON, replace(SEASON_OVER, next_race=OPENER_2027), "UTC"
    )
    assert opener_in.chips[-1] == "When does 2027 start?"

    # No race with a result to name (an empty season in the data): the
    # question stays the calendar one rather than naming no race
    nothing = build_briefing(
        View.OFF_SEASON, replace(SEASON_OVER, last_race=None), "UTC"
    )
    assert nothing.chips[-1] == "When does 2027 start?"

    # A finale with no result yet: the latest race that has one is named
    late = replace(SEASON_OVER, after_round=22, remaining=(ABU_DHABI,), last_race=QATAR)
    assert build_briefing(View.OFF_SEASON, late, "UTC").chips[-1] == (
        "Who won the 2026 Qatar Grand Prix?"
    )


def test_the_off_season_gives_round_one_when_its_in_the_data() -> None:
    snap = replace(SEASON_OVER, next_race=OPENER_2027)

    utc = build_briefing(View.OFF_SEASON, snap, "UTC").lines[-1]
    assert utc.call == "2027 starts Sun 7 Mar in Melbourne."
    full = build_briefing(View.OFF_SEASON, snap, "America/Los_Angeles")
    la = full.lines[-1]
    assert la.call == "2027 starts Sat 6 Mar in Melbourne."
    without = build_briefing(View.OFF_SEASON, SEASON_OVER, "America/Los_Angeles")
    assert _tags(full) == _tags(without)
    assert _calls(full)[:3] == _calls(without)[:3]
    # Only the last chip changes: once round 1 is in, it asks when 2027 starts
    assert full.chips[:3] == without.chips[:3]
    assert (full.chips[3], without.chips[3]) == (
        "When does 2027 start?",
        "Who won the 2026 Abu Dhabi Grand Prix?",
    )
    assert la.detail == (
        "Round 1 is the Australian Grand Prix, at the Albert Park Grand Prix "
        "Circuit: lights out Sat 6 Mar, 8:00 pm PST."
    )


@pytest.mark.parametrize("zone", ["Pacific/Auckland", "America/Los_Angeles", "UTC"])
def test_a_race_with_no_start_time_gives_its_stored_date_and_no_time(
    zone: str,
) -> None:
    # The data has the opener's date only, and midday UTC stands in for its
    # start: that reads as Monday in Auckland, so the day is the stored date,
    # and no lights-out time is made up
    opener = replace(OPENER_2027, start=_utc("2027-03-07T12:00Z"), timed=False)
    off = replace(SEASON_OVER, next_race=opener)
    season = build_briefing(View.OFF_SEASON, off, zone)
    assert season.lines[-1].call == "2027 starts Sun 7 Mar in Melbourne."
    assert season.lines[-1].detail == (
        "Round 1 is the Australian Grand Prix, at the Albert Park Grand Prix "
        "Circuit. Its start time isn't in the data yet."
    )


def test_the_off_season_crowns_no_one_a_race_without_a_result_could_still_change() -> (
    None
):
    # Part 1 leaves a race with no result 3 days after its start, so the off-season
    # can come with the finale still in the data. A cancelled race and a late
    # result look the same there, so the race still counts as left to run
    close = (replace(STANDINGS[0], points=299), *STANDINGS[1:])
    snap = replace(SEASON_OVER, after_round=22, standings=close, remaining=(ABU_DHABI,))
    b = build_briefing(View.OFF_SEASON, snap, "UTC")
    assert _tags(b) == ["TITLE", "SECOND PLACE", "TEAMS", "NEXT SEASON"]
    assert b.lines[0].call == "Antonelli leads by 20 after round 22."
    assert b.lines[0].detail == (
        "Antonelli has 9 wins and 299 points. The Abu Dhabi Grand Prix has no "
        "result in the data yet, worth 25 points at most."
    )
    texts = [t for x in b.lines for t in (x.call, x.detail)] + list(b.chips)
    assert not [t for t in texts if "champion" in t.lower()]
    assert b.chips[0] == "Can anyone catch Antonelli?"
    # 142 clear with 43 left: the teams' title is decided all the same
    assert b.lines[2].call == "Mercedes won the teams' title: 652 points."
    # Named with its season, since the chat gets the chip's text alone
    assert b.chips[2] == "Who won the 2026 teams' title?"

    # A lead bigger than what's left still names the champion
    clear = build_briefing(View.OFF_SEASON, replace(snap, standings=STANDINGS), "UTC")
    assert clear.lines[0].call == "Antonelli is the 2026 champion."
    assert clear.chips[0] == "How did Antonelli win the 2026 title?"

    # And a teams' fight the race could change names no team champion
    teams = (CONSTRUCTORS[0], replace(CONSTRUCTORS[1], points=630), *CONSTRUCTORS[2:])
    open_teams = build_briefing(
        View.OFF_SEASON, replace(snap, constructors=teams), "UTC"
    )
    assert "TEAMS" not in _tags(open_teams)
    assert open_teams.chips[2] == "Who leads the 2026 teams' title?"


def test_the_off_season_counts_every_race_without_a_result() -> None:
    late = replace(ABU_DHABI, round=22, name="Qatar Grand Prix")
    close = (replace(STANDINGS[0], points=299), *STANDINGS[1:])
    two = replace(
        SEASON_OVER, after_round=21, standings=close, remaining=(late, ABU_DHABI)
    )
    b = build_briefing(View.OFF_SEASON, two, "UTC")
    assert b.lines[0].detail.endswith(
        "Two races have no result in the data yet, worth 50 points at most."
    )


def test_points_level_at_the_top_read_as_level_not_a_lead_of_zero() -> None:
    level = (STANDINGS[0], replace(STANDINGS[1], points=390), *STANDINGS[2:])
    week_snap = replace(RACE_WEEK_VEGAS, standings=level)
    week = build_briefing(View.RACE_WEEK, week_snap, "UTC")
    assert week.lines[1].call == "Antonelli and Verstappen level on points, 75 left."

    over = build_briefing(View.OFF_SEASON, replace(SEASON_OVER, standings=level), "UTC")
    assert over.lines[0].detail == (
        "Antonelli has 9 wins and 390 points after round 23, level on points "
        "with Verstappen."
    )

    tied = (STANDINGS[0], STANDINGS[1], replace(STANDINGS[2], points=279))
    tied += STANDINGS[3:]
    over_snap = replace(SEASON_OVER, standings=tied)
    second = build_briefing(View.OFF_SEASON, over_snap, "UTC")
    assert second.lines[1].call == "Verstappen is second, level on points with Russell."
    for b in (week, over, second):
        texts = [t for x in b.lines for t in (x.call, x.detail)]
        assert not [t for t in texts if re.search(r"\b0 (points )?(ahead|clear)", t)]


def test_a_final_tie_on_points_still_names_the_champions() -> None:
    # Nothing left to run: the final order decides (countback), level or not
    level = (STANDINGS[0], replace(STANDINGS[1], points=390), *STANDINGS[2:])
    teams = (CONSTRUCTORS[0], replace(CONSTRUCTORS[1], points=652), *CONSTRUCTORS[2:])
    latest = replace(AFTER_VEGAS.latest, race=ABU_DHABI)
    last_race = replace(
        AFTER_VEGAS,
        after_round=23,
        standings=level,
        constructors=teams,
        remaining=(),
        next_race=None,
        latest=latest,
    )
    after = build_briefing(View.AFTER_RACE, last_race, "UTC")
    assert _tags(after) == ["TITLE", "CLIMBER", "OUT"]
    assert after.lines[0].call == "Antonelli is champion, level on points."

    over = replace(SEASON_OVER, standings=level, constructors=teams)
    b = build_briefing(View.OFF_SEASON, over, "UTC")
    assert _tags(b) == ["CHAMPION", "SECOND PLACE", "TEAMS", "NEXT SEASON"]
    assert b.lines[2].call == "Mercedes won the teams' title: 652 points."

    # With races still to run, a tie is still open: no champion, no TEAMS line
    week = build_briefing(
        View.RACE_WEEK,
        replace(RACE_WEEK_VEGAS, standings=level, constructors=teams),
        "UTC",
    )
    assert _tags(week) == ["RACE WEEK", "TITLE", "LAST YEAR"]
    assert week.lines[1].call == "Antonelli and Verstappen level on points, 75 left."


@pytest.mark.parametrize(
    ("view", "snap"),
    [
        (View.RACE_WEEK, RACE_WEEK_VEGAS),
        (View.AFTER_RACE, AFTER_VEGAS),
        (View.OFF_SEASON, SEASON_OVER),
    ],
)
def test_one_driver_and_one_team_in_the_standings(view: View, snap: Snapshot) -> None:
    alone = replace(snap, standings=STANDINGS[:1], constructors=CONSTRUCTORS[:1])
    b = build_briefing(view, alone, "UTC")
    texts = [t for x in b.lines for t in (x.call, x.detail)]
    assert not [t for t in texts if "level" in t or re.search(r"\b0 (points )?", t)]
    if view is View.RACE_WEEK:
        assert b.lines[1].call == "Title leader: Antonelli."
    if view is View.OFF_SEASON:
        assert b.lines[0].call == "Antonelli is the 2026 champion."


# ── Time zones ───────────────────────────────────────────────────


def test_times_are_in_the_readers_zone_with_its_abbreviation() -> None:
    la = build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, "America/Los_Angeles")
    assert la.zone == "America/Los_Angeles"
    assert la.lines[0].detail == (
        "The Las Vegas Strip Street Circuit. Practice 1 is Thu 19 Nov, 4:30 pm "
        "PST; qualifying Fri 20 Nov, 8:00 pm PST; lights out Sat 21 Nov, 8:00 pm PST."
    )

    # Summer time in Los Angeles
    summer = replace(VEGAS, start=_utc("2026-07-05T14:00Z"), sessions=())
    b = build_briefing(
        View.RACE_WEEK,
        replace(RACE_WEEK_VEGAS, next_race=summer, remaining=(summer, QATAR)),
        "America/Los_Angeles",
    )
    assert b.lines[0].detail.endswith("Lights out Sun 5 Jul, 7:00 am PDT.")


@pytest.mark.parametrize(
    "zone", [None, "", "   ", "Europe/../UTC", "/etc/localtime", "Not/AZone", "America"]
)
def test_a_missing_unknown_or_path_like_zone_falls_back_to_utc(
    zone: str | None,
) -> None:
    assert reader_zone(zone).tzname(None) == "UTC"
    b = build_briefing(View.RACE_WEEK, RACE_WEEK_VEGAS, zone)
    assert b.zone == "UTC"
    assert b.lines[0].detail.endswith("lights out Sun 22 Nov, 4:00 am UTC.")


def test_zone_names_resolve_without_the_hosts_zone_files() -> None:
    # A slim container can lack /usr/share/zoneinfo. The pinned tzdata package
    # must still give Los Angeles, not a silent fall back to UTC
    zoneinfo.ZoneInfo.clear_cache()
    zoneinfo.reset_tzpath(to=[])
    try:
        zone = reader_zone("America/Los_Angeles")
        assert getattr(zone, "key", None) == "America/Los_Angeles"
        assert datetime(2026, 1, 1, tzinfo=zone).tzname() == "PST"
    finally:
        zoneinfo.reset_tzpath()
        zoneinfo.ZoneInfo.clear_cache()


# ── Every call fits, and nothing prints a missing value ─────────


LONG_SURNAME = "Montgomerie-Charrington"  # the longest in Jolpica since 1950
LONG_TEAM = "Lotus-Pratt & Whitney"  # the longest constructor name
LONG_PLACE = "Eastern Cape Province"  # the longest circuit locality


def _long(snap: Snapshot) -> Snapshot:
    def driver(d: Driver) -> Driver:
        return replace(d, last=LONG_SURNAME, team=LONG_TEAM)

    def placed(p: Placed) -> Placed:
        return replace(p, last=LONG_SURNAME, team=LONG_TEAM, grid=19)

    def race(r: RaceInfo | None) -> RaceInfo | None:
        if r is None:
            return None
        return replace(
            r,
            name="Eastern Cape Province Grand Prix",
            locality=LONG_PLACE,
            circuit="Autodromo Internazionale del Mugello",
            round=22,
        )

    latest = snap.latest and replace(
        snap.latest,
        race=race(snap.latest.race),
        podium=tuple(placed(p) for p in snap.latest.podium),
        climber=snap.latest.climber
        and replace(snap.latest.climber, last=LONG_SURNAME, team=LONG_TEAM),
        retired=snap.latest.retired
        and tuple(
            replace(r, last=LONG_SURNAME, team=LONG_TEAM) for r in snap.latest.retired
        ),
    )
    last_year = snap.last_year and replace(
        snap.last_year, podium=tuple(placed(p) for p in snap.last_year.podium)
    )
    reigning = snap.reigning and replace(
        snap.reigning,
        champion=driver(snap.reigning.champion),
        team=replace(snap.reigning.team, name=LONG_TEAM),
    )
    return replace(
        snap,
        rounds=24,
        standings=tuple(driver(d) for d in snap.standings),
        constructors=tuple(replace(t, name=LONG_TEAM) for t in snap.constructors),
        remaining=tuple(race(r) for r in snap.remaining),
        next_race=race(snap.next_race),
        latest=latest,
        last_year=last_year,
        reigning=reigning,
    )


EVERY_FIXTURE = [
    (View.RACE_WEEK, RACE_WEEK_VEGAS),
    (View.RACE_WEEK, RACE_WEEK_OPEN),
    (View.RACE_WEEK, OPENER_WEEK),
    (View.AFTER_RACE, AFTER_VEGAS),
    (View.AFTER_RACE, replace(AFTER_VEGAS, next_race=None, remaining=())),
    (View.OFF_SEASON, SEASON_OVER),
    (View.OFF_SEASON, replace(SEASON_OVER, next_race=OPENER_2027)),
]


@pytest.mark.parametrize("zone", ["America/Los_Angeles", "UTC"])
@pytest.mark.parametrize("names", ["real", "longest"])
@pytest.mark.parametrize(("view", "snap"), EVERY_FIXTURE)
def test_every_call_fits_and_nothing_prints_a_missing_value(
    view: View, snap: Snapshot, names: str, zone: str
) -> None:
    b = build_briefing(view, _long(snap) if names == "longest" else snap, zone)

    assert b.lines
    assert len(b.chips) == 4
    # Each chip asks its own question (and is its button's key on the page)
    assert len(set(b.chips)) == 4, b.chips
    for line in b.lines:
        limit = WIDE_CALL_MAX if line.tag in ("CLIMBER", "OUT") else CALL_MAX
        assert 0 < len(line.call) <= limit, line.call
        assert len(line.drivers) <= 2
    texts = [t for line in b.lines for t in (line.call, line.detail)] + list(b.chips)
    for text in texts:
        assert "undefined" not in text, text
        assert "None" not in text, text
        assert not re.search(r"\bnan\b", text, re.IGNORECASE), text


# A driver is named, never "he": the rules can't know anyone's pronouns
_PRONOUN = re.compile(r"\b(he|him|his|she|her|hers)\b", re.IGNORECASE)


@pytest.mark.parametrize(("view", "snap"), EVERY_FIXTURE)
def test_the_lines_name_drivers_instead_of_guessing_pronouns(
    view: View, snap: Snapshot
) -> None:
    b = build_briefing(view, snap, "UTC")

    texts = [t for line in b.lines for t in (line.call, line.detail)] + list(b.chips)
    for text in texts:
        assert not _PRONOUN.search(text), text


RACE_LINES = {"RACE WEEK", "NEXT RACE", "NEXT SEASON"}


@pytest.mark.parametrize("zone", ["America/Los_Angeles", "UTC"])
@pytest.mark.parametrize("names", ["real", "longest"])
@pytest.mark.parametrize(("view", "snap"), EVERY_FIXTURE)
def test_a_shortened_call_keeps_the_start_time_in_its_detail(
    view: View, snap: Snapshot, names: str, zone: str
) -> None:
    snap = _long(snap) if names == "longest" else snap
    b = build_briefing(view, snap, zone)

    race_lines = [line for line in b.lines if line.tag in RACE_LINES]
    if view is View.AFTER_RACE:
        # The next race has its own panel on the page after a race
        assert race_lines == []
        return
    if snap.next_race is None:
        assert all("dates aren't in my data yet" in line.call for line in race_lines)
        return
    assert race_lines
    lights_out = when(snap.next_race.start, reader_zone(zone))
    for line in race_lines:
        assert lights_out in line.call + " " + line.detail, line


def test_a_call_that_cant_fit_is_an_error_not_a_cut_line() -> None:
    assert fit_call("x" * 60, "", "Short.") == "Short."
    with pytest.raises(ValueError, match="52"):
        fit_call("x" * 53, "y" * 60)


def test_half_points_print_as_they_are() -> None:
    half = (replace(STANDINGS[0], points=390.5), *STANDINGS[1:])
    b = build_briefing(View.OFF_SEASON, replace(SEASON_OVER, standings=half), "UTC")
    assert b.lines[0].detail == (
        "Antonelli has 9 wins and 390.5 points after round 23, 111.5 clear of "
        "Verstappen."
    )


def _title(b: Briefing) -> Line:
    return next(x for x in b.lines if x.tag == "TITLE")


def test_a_sprint_already_run_no_longer_counts_toward_the_points_left() -> None:
    # The final weekend between its sprint and its Grand Prix: Antonelli is 30
    # clear, and only the Grand Prix's 25 points are still to win
    run = replace(ABU_DHABI, sprint=True, sprint_run=True)
    to_run = replace(run, sprint_run=False)
    week = replace(
        RACE_WEEK_VEGAS,
        after_round=22,
        standings=(replace(STANDINGS[0], points=309), *STANDINGS[1:]),
        last_year=None,
    )

    after_sprint = build_briefing(
        View.RACE_WEEK, replace(week, remaining=(run,), next_race=run), "UTC"
    )
    before_sprint = build_briefing(
        View.RACE_WEEK, replace(week, remaining=(to_run,), next_race=to_run), "UTC"
    )

    assert _title(after_sprint).call == "Antonelli is champion: 30 points clear."
    assert _title(after_sprint).detail.startswith(
        "One race is left, worth 25 points at most with no sprints"
    )
    assert _title(before_sprint).call == "Antonelli leads by 30, with 33 left."


def test_a_champion_alone_in_the_standings_is_clear_of_nobody() -> None:
    finale = replace(
        AFTER_VEGAS,
        after_round=23,
        standings=(STANDINGS[0],),
        remaining=(),
        next_race=None,
        latest=replace(AFTER_VEGAS.latest, race=ABU_DHABI),
    )

    b = build_briefing(View.AFTER_RACE, finale, "UTC")

    assert _title(b).call == "Antonelli is the champion."


def test_after_the_finale_a_skipped_race_without_a_result_is_no_next_race() -> None:
    # Qatar never got a result and the clock moved on (part 1): after Abu Dhabi,
    # with no 2027 dates, Qatar still counts for the title but isn't still to come
    finale = replace(
        AFTER_VEGAS,
        after_round=23,
        remaining=(QATAR,),
        next_race=None,
        latest=replace(AFTER_VEGAS.latest, race=ABU_DHABI),
    )

    b = build_briefing(View.AFTER_RACE, finale, "UTC")

    # Qatar still counts for the title, and no line names a race still to come
    assert _tags(b) == ["TITLE", "CLIMBER", "OUT"]
    assert "One race is left" in b.lines[0].detail


@pytest.mark.parametrize(
    ("view", "snapshot", "message"),
    [
        (
            View.AFTER_RACE,
            replace(AFTER_VEGAS, latest=replace(AFTER_VEGAS.latest, race=OPENER_2027)),
            "after a 2027 race the 2027 snapshot is needed, not 2026's",
        ),
        (
            View.AFTER_RACE,
            replace(AFTER_VEGAS, next_race=None),
            "races are left to run but the next race is missing",
        ),
        (
            View.OFF_SEASON,
            replace(OPENER_WEEK, next_race=OPENER_2027),
            "the off-season after 2027 needs a later season's race, not 2027's",
        ),
    ],
)
def test_a_snapshot_that_doesnt_fit_its_view_is_refused(
    view: View, snapshot: Snapshot, message: str
) -> None:
    with pytest.raises(ValueError, match=re.escape(message)):
        build_briefing(view, snapshot, "UTC")
