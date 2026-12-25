"""Write the engineer's saved answers for the homepage's tracks.

Usage (from backend/):
    python scripts/write_race_answers.py --season 2026              # every race
    python scripts/write_race_answers.py --season 2026 --round 23   # one race

A click on a track asks "How did Antonelli win the Italian Grand Prix from
19th?" and opens the answer saved here at once: the live chat takes two
questions a minute from a reader and 40 a day in all. Run it after each race,
once ingest_knowledge.py has written the race's document, then read what it
wrote before committing it.

Each answer comes from the answer model on Groq, from its race's document in
knowledge/races/ and nothing else, and is kept only if it passes the checks in
``problems``: every number and every name in it is in the document, it says
where the winner started, and it's short. A failed answer is asked for again
with what was wrong; exits 1 if a race is still without one, and then writes
nothing for it.

Writes frontend/lib/constants/race-answers.json: season, then question, then
answer. The question names the winner and the grid place, and the page looks an
answer up by it, so a corrected result never shows an old answer.

Spend: one Groq request a race and one more for each retry, from the free
tier's daily limit, which production shares. Never run it in CI.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import re
import sys
from dataclasses import dataclass, replace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

RACES_DIR = ROOT / "knowledge" / "races"
OUT_PATH = ROOT.parent / "frontend" / "lib" / "constants" / "race-answers.json"
CLIMBS = "Biggest climbs from grid to finish"
RETIRED = "Retired from the race"
TRIES = 3
MIN_WORDS = 25
MAX_WORDS = 65

# As the homepage says a grid place (gridPlace in frontend/lib/home.ts)
_PLACES = "second third fourth fifth sixth seventh eighth ninth tenth".split()
_ORDINALS = {word: n for n, word in enumerate(["first", *_PLACES], start=1)}
_COUNTS = {
    word: n
    for n, word in enumerate(
        "one two three four five six seven eight nine ten eleven twelve".split(),
        start=1,
    )
}
_COUNTS |= {"twice": 2}

PROMPT = """\
You are PitWall's race engineer, answering a fan on the site's homepage. You \
are calm, warm and plain-spoken, and kind to someone new to Formula 1.

Write 2 or 3 short sentences, 30 to 55 words in all, from the facts below only.
- The first sentence says how the winner did it as the facts show it: where \
they started, and how many seconds ahead of second place they finished. Give the \
winner's full name, and full names for anyone else.
- Then tell one or two of the lines under "Worth telling", the ones that say \
most about the day. Always name the drivers: never "several front-runners".
- The facts give only the grid, the result, the gaps and who retired. They don't \
show passes, pace, tyres, tactics, who led or how anyone kept a place, so never \
write "held on", "led", "controlled", "charged" or a reason for anything.
- Never mention the facts themselves, a report or what isn't known.
- Write places as "pole", "second" to "tenth", then "11th", "19th", never "P2" \
or "nineteenth". Give gaps to the thousandth, "2.974 seconds".
- Plain text: no headings, lists, bold or dashes. Don't start with the race's name.

An answer about a made-up race, for its tone only:
Ana Silva started from sixth on the grid and finished 0.412 seconds ahead of her \
teammate Joe Park. Pole-sitter Max Stone retired, and it was Silva's third win in \
a row."""

# Claims a race document can't support, and talk about the document itself
_BANNED = re.compile(
    r"\b(report|summary|data|facts?|according|overt(?:ook|ake|aking)|pass(?:ed|es|ing)"
    r"|strateg\w+|tyres?|pace|dominat\w+|led|leading|lead|lights to flag"
    r"|start to finish|held (?:on|off)|hold(?:ing)? (?:on|off)|fended|control\w*"
    r"|charg\w+|convert\w*|secur\w+|thanks to|because|due to|crash\w*|collision"
    r"|collided|rain|wet|safety car|undercut|mistake|error|another|further"
    r"|qualif\w+|impress\w+|highlight\w*|surg\w+)\b",
    re.IGNORECASE,
)
_NAME = re.compile(r"\b[A-ZÀ-Þ][\w'-]*")
# Curly quotes, narrow spaces and Unicode hyphens as their plain forms
_PLAIN = {0x2018: "'", 0x2019: "'", 0x2010: "-", 0x2011: "-", 0x202F: " ", 0xA0: " "}


@dataclass(frozen=True)
class Race:
    """What one race's document says, as the answer needs it."""

    season: int
    round: int
    name: str
    winner: str
    grid: int | None
    facts: str

    @property
    def surname(self) -> str:
        return self.winner.split()[-1]


def grid_place(grid: int | None) -> str | None:
    """Where the winner started, as the homepage's question says it."""
    if grid is None:
        return None
    if grid == 0:
        return "the pit lane"
    if grid == 1:
        return "pole"
    return _PLACES[grid - 2] if grid <= 10 else ordinal(grid)


def ordinal(n: int) -> str:
    """ "19th", "21st"."""
    if 11 <= n % 100 <= 13:
        return f"{n}th"
    return f"{n}{ {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th') }"


def question(race: Race) -> str:
    """The question the race's track asks (trackQuestion in the frontend)."""
    place = grid_place(race.grid)
    start = f" from {place}" if place else ""
    return f"How did {race.surname} win the {race.name}{start}?"


def _section(body: str, title: str) -> str:
    match = re.search(
        rf"^#+ {re.escape(title)}\n(.*?)(?=^#+ |\Z)", body, re.MULTILINE | re.DOTALL
    )
    return match.group(1).strip() if match else ""


def read_race(path: Path) -> Race:
    """A race's document, cut to what an answer can use.

    Raises:
        ValueError: The document has no title, winner or podium.
    """
    text = path.read_text()
    title = re.search(r"^# (.+?) (\d{4}) — Race Summary$", text, re.MULTILINE)
    number = re.search(r"^round: (\d+)$", text, re.MULTILINE)
    winner = re.search(r"^\*\*Winner:\*\* (.+?) \((.+)\)$", text, re.MULTILINE)
    podium = _section(text, "Podium")
    if not (title and number and winner and podium):
        raise ValueError(f"{path.name}: no title, round, winner or podium")
    first = re.search(r"\*\*P1:\*\* .*?started (P(\d+)|from the pit lane)", podium)
    grid = None if first is None else int(first.group(2) or 0)
    parts = [
        f"Race: {title.group(1)} {title.group(2)}",
        f"Winner: {winner.group(1)} ({winner.group(2)})",
        "Podium (gaps are to the winner):\n" + podium.replace(" +0.000s", ""),
    ]
    for heading, label in (
        ("Biggest Movers", CLIMBS),
        ("Retirements/DNFs", RETIRED),
        ("Did not start", "Didn't start"),
    ):
        lines = _section(text, heading)
        if lines:
            parts.append(f"{label}:\n{lines}")
    return Race(
        season=int(title.group(2)),
        round=int(number.group(1)),
        name=title.group(1),
        winner=winner.group(1),
        grid=grid,
        facts="\n\n".join(parts),
    )


def _driver_lines(facts: str, label: str) -> list[tuple[str, int]]:
    """Each driver in one of a race's lists, with the number its line gives."""
    block = re.search(rf"^{re.escape(label)}:\n((?:- .+\n?)+)", facts, re.MULTILINE)
    if not block:
        return []
    rows = re.findall(
        r"^- (.+?): (?:.*\(\+(\d+) places\)|Retired \(started P(\d+)\))$",
        block.group(1),
        re.MULTILINE,
    )
    return [(name, int(gained or grid)) for name, gained, grid in rows]


def worth_telling(race: Race, wins: int, streak: int) -> list[str]:
    """What stands out in a race, said outright so the model needn't work it out."""
    lines = []
    for name, grid in _driver_lines(race.facts, RETIRED):
        if grid <= 4:
            place = "pole" if grid == 1 else f"{grid_place(grid)} on the grid"
            lines.append(f"{name}, who started from {place}, retired.")
    for name, gained in _driver_lines(race.facts, CLIMBS):
        if gained >= 10 and name != race.winner:
            lines.append(f"{name} gained {gained} places from grid to finish.")
    gaps = [float(g) for g in re.findall(r"\+(\d+\.\d+)s", race.facts)]
    if len(gaps) == 2 and gaps[1] < 3:
        lines.append(f"The first three finished within {gaps[1]} seconds.")
    nth = ordinal(wins) if wins > 10 else ["first", *_PLACES][wins - 1]
    lines.append(f"It was {race.surname}'s {nth} win of {race.season}.")
    if streak > 1:
        row = ordinal(streak) if streak > 10 else ["first", *_PLACES][streak - 1]
        lines.append(f"It was {race.surname}'s {row} win in a row.")
    return lines


def with_stories(races: list[Race]) -> list[Race]:
    """Each race's facts with what's worth telling, wins counted over the season.

    ``races`` is the whole season in round order, or the count would be wrong.
    """
    wins: dict[str, int] = {}
    streak = 0
    out = []
    for i, race in enumerate(races):
        wins[race.winner] = wins.get(race.winner, 0) + 1
        streak = streak + 1 if i and races[i - 1].winner == race.winner else 1
        lines = "\n- ".join(worth_telling(race, wins[race.winner], streak))
        out.append(replace(race, facts=f"{race.facts}\n\nWorth telling:\n- {lines}"))
    return out


_TEENS = {
    "eleven": 11,
    "twelve": 12,
    "thirteen": 13,
    "fourteen": 14,
    "fifteen": 15,
    "sixteen": 16,
    "seventeen": 17,
    "eighteen": 18,
    "nineteen": 19,
    "twenty": 20,
}


def in_figures(text: str) -> str:
    """Numbers past ten in figures: "nineteenth" is "19th", "fourteen" is "14".

    The page's question has them that way, and the checks can then read them."""
    words = {}
    for word, n in _TEENS.items():
        words[word] = str(n)
        stem = {"twelve": "twelf", "twenty": "twentie"}.get(word, word)
        words[f"{stem}th"] = ordinal(n)
    for unit, n in _ORDINALS.items():
        if n < 10:
            words[f"twenty-{unit}"] = ordinal(20 + n)
    pattern = "|".join(sorted(words, key=len, reverse=True))
    return re.sub(
        rf"\b({pattern})\b",
        lambda m: words[m.group(1).lower()],
        text,
        flags=re.IGNORECASE,
    )


def _numbers(text: str) -> set[str]:
    """Every number in a text, places and counts written as words included."""
    found = set(re.findall(r"\d+(?:[.:]\d+)*", text))
    for word in re.findall(r"[a-z]+", text.lower()):
        n = _ORDINALS.get(word) or _COUNTS.get(word)
        if n:
            found.add(str(n))
    return found


def problems(answer: str, race: Race) -> list[str]:
    """Why an answer can't be kept, one reason a line; empty when it can."""
    text = " ".join(answer.split())
    reasons = []
    words = len(text.split())
    if not MIN_WORDS <= words <= MAX_WORDS:
        reasons.append(f"it has {words} words, not {MIN_WORDS} to {MAX_WORDS}")
    if race.winner not in text:
        reasons.append(f"it doesn't give the winner's full name, {race.winner}")
    place = grid_place(race.grid)
    if place and place not in text.lower():
        reasons.append(f"it doesn't say the winner started from {place}")
    gap = re.search(r"\+(\d+\.\d+)s", race.facts)
    if gap and gap.group(1) not in text:
        reasons.append(f"it doesn't give the winning gap in figures, {gap.group(1)}")
    # "one" is a word before it's a number ("one of", "no one")
    extra = _numbers(text) - _numbers(race.facts) - {str(race.season), "1"}
    if extra:
        reasons.append(f"these numbers aren't in the facts: {', '.join(sorted(extra))}")
    # Most small numbers are somewhere in the facts, so a win count is checked by itself
    counted = set(re.findall(r"'s (\w+) win\b", race.facts))
    said = re.findall(
        r"\b(\w+) (?:(?:consecutive|straight) )?(?:win|victory|in a row)\b", text
    )
    wrong = {w.lower() for w in said if w.lower() in _ORDINALS} - counted
    if wrong:
        reasons.append(f"it counts the wins wrongly: {', '.join(sorted(wrong))}")
    known = set(_NAME.findall(race.facts))
    # A sentence's first word has a capital of its own
    starts = {m.group(1) for m in re.finditer(r"(?:^|[.!?] )([A-ZÀ-Þ][\w'-]*)", text)}
    names = {w.removesuffix("'s").rstrip("'") for w in _NAME.findall(text)}
    strangers = {w for w in names if w not in known and w not in starts}
    if strangers:
        reasons.append(
            f"these names aren't in the facts: {', '.join(sorted(strangers))}"
        )
    banned = sorted({m.group(0).lower() for m in _BANNED.finditer(text)})
    if banned:
        reasons.append(f"it says {', '.join(repr(b) for b in banned)}")
    if re.search(r"[*#_\u2022\u2013\u2014]|\bP\d", text):
        reasons.append("it has a heading, a list, bold, a dash or a place like P2")
    return reasons


async def write_answer(llm, race: Race) -> tuple[str | None, list[str]]:
    """One race's answer, or None with every try and what was wrong with it."""
    from app.llm.base import Message

    messages = [
        Message(role="system", content=PROMPT),
        Message(role="user", content=f"{race.facts}\n\nQuestion: {question(race)}"),
    ]
    tried: list[str] = []
    for _ in range(TRIES):
        raw = await llm.generate(messages, temperature=0.4, max_tokens=2048)
        answer = in_figures(" ".join(raw.translate(_PLAIN).split()))
        reasons = problems(answer, race)
        if not reasons:
            return answer, []
        tried.append(f"{'; '.join(reasons)}: {answer}")
        messages += [
            Message(role="assistant", content=answer),
            Message(
                role="user",
                content=f"Write it again: {'; '.join(reasons)}. Keep every rule.",
            ),
        ]
    return None, tried


async def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--season", type=int, required=True)
    parser.add_argument(
        "--round", type=int, action="append", default=[], help="Repeat for more"
    )
    parser.add_argument("--out", type=Path, default=OUT_PATH)
    args = parser.parse_args()

    paths = sorted(RACES_DIR.glob(f"{args.season}-r*.md"))
    races = with_stories([read_race(path) for path in paths])
    chosen = [r for r in races if not args.round or r.round in args.round]
    if not chosen:
        parser.error(f"no such race in {RACES_DIR} for {args.season}")

    # Here, not at the top, so the tests can load this file without Groq's SDK
    from intent_cache import PatientLLM

    from app.config import settings
    from app.llm.base import LLMError
    from app.llm.factory import create_llm

    llm = PatientLLM(create_llm(settings.llm_model))
    saved = json.loads(args.out.read_text()) if args.out.exists() else {}
    season = saved.setdefault(str(args.season), {})
    missed = 0
    for race in chosen:
        try:
            answer, reasons = await write_answer(llm, race)
        except LLMError as exc:
            answer, reasons = None, [f"the answer model failed: {exc}"]
        print(f"\nR{race.round} {question(race)}")
        if answer is None:
            missed += 1
            print("  ! " + "\n  ! ".join(reasons))
            continue
        print(f"  {answer}")
        season[question(race)] = answer
        # After each one, so a run that stops keeps what it paid for. A race's
        # old question goes when its result has changed; the rest stay in order
        order = [question(r) for r in races]
        saved[str(args.season)] = season = {q: season[q] for q in order if q in season}
        args.out.write_text(json.dumps(saved, indent=2, ensure_ascii=False) + "\n")
    print(f"\n{len(chosen) - missed} of {len(chosen)} answers written to {args.out}")
    return 1 if missed else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
