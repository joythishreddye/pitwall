"""Map the intent classifier's entities onto refs the knowledge base actually uses.

The classifier is a language model. It writes "lando_norris" where the
documents say "norris" and "singapore" where they say "marina_bay", and it
misses newer names (Lindblad, Cadillac, Madring) entirely. A metadata filter on
a ref no document carries returns nothing, and retrieval quietly falls back to
generic results. The linker repairs refs deterministically from the database
catalog and spots entities the classifier missed.

It also enforces the filter rules the eval baseline supports:

* never filter on ``category`` alone (it hid the regulations docs);
* keep ``season`` only alongside a circuit (profiles carry no season), and
  take it from the question when the classifier leaves it out and the
  question names exactly one year. A season taken that way also names the
  circuit's profile (``circuit_profile``) for a guaranteed slot: "Why is
  Suzuka hard on tyres for the 2026 cars?" asks about the track, and the
  profile carries no season (#44);
* no race or circuit filter for years before the first season the knowledge
  base covers (its race docs start in 2018, so "Suzuka in 1989" lives in
  the history docs);
* comparisons use no filter, and entity searches cover each side;
* a corner the question names beats a different circuit the classifier
  filtered on, when it is the only circuit the scan finds and the question
  names neither the classifier's circuit (weak aliases count for that) nor
  a race ("GP", "Grand Prix"): "Is Blanchimont taken flat out?" filters to
  Spa even when the classifier says Monaco. A full circuit name or a race
  name never overrides: "the Japanese GP" names Suzuka with no alias to
  show it;
* a scan of the question trusts only unambiguous names: full names, team and
  circuit names, circuit cities, famous corner names (``_CORNER_ALIASES``),
  and refs that aren't also everyday words.
  Weak aliases still repair names the classifier gave, but a scan skips
  them, so a stray word can't filter the answer out. Weak aliases are:
  - country names, including the refs "bahrain" and "monaco";
  - places that are also people or words ("americas", "villeneuve");
  - word-like surnames ("a stroll");
  - "aston".

  A weak circuit alias counts only inside a race name ("Monaco Grand Prix").

The classifier doesn't know today's date, so the linker reads the years a
question means without writing them:

* a race named without a year ("the Abu Dhabi Grand Prix": one circuit, "Grand
  Prix" or "GP" in the singular) is the latest one run, the newest season with
  a race doc at that circuit, unless the question asks across its history
  ("the most", "ever", "every winner", "the first Abu Dhabi GP") or about a
  race still to come ("when does", "will", "this weekend", "who's on pole");
* "last year" and "last season" mean the calendar year before today's, "this
  year" and "this season" today's (``today``, UTC), or the newest season with a
  race doc while the new year has none: in January, "who won the title this
  season?" is about the one that just ended. A question about something still
  to come keeps today's year, and one that names both means two seasons;
* either beats a season the classifier gave, which can only be a guess, and
  names the circuit's profile for a slot, as a year read from the question
  does;
* "since 2018" means every year from then on, never 2018 alone: it gives no
  season, and a season the classifier took from it is dropped. "Since 1980"
  starts before the race docs, so it filters no circuit either;
* a question about a title, a championship, a champion or the standings names
  its season's page (``season_page``) for a slot: the year in the question,
  else a latest race's season, else the classifier's, else the newest page; a
  season with no page names none.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections import Counter
from collections.abc import Callable, Iterable, Set
from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from supabase import Client

from app.db.supabase import fetch_all

logger = logging.getLogger(__name__)

# Aliases shorter than this cause false matches in free text ("rb", "per")
_MIN_ALIAS_LEN = 4
_SHORT_ALIASES = frozenset({"spa"})
_EXTRA_TEAM_ALIASES = {
    "racing bulls": "rb",
    "red bull racing": "red_bull",
}
# Weak aliases resolve a name the classifier gives, but a scan of the
# question ignores them ("a stroll around Monza", "Aston Villa").
_WEAK_TEAM_ALIASES = {"aston": "aston_martin"}
_WORD_SURNAMES = frozenset({"stroll", "button", "hill"})
# Circuit refs that are also people or everyday words ("Jacques Villeneuve")
_WORD_CIRCUIT_ALIASES = frozenset(
    {"americas", "villeneuve", "rodriguez", "ricard", "vegas"}
)
# A weak circuit alias still counts as part of a race name ("Monaco GP")
_RACE_NAME_WORDS = ("grand prix", "gp")
# Corners the circuit docs describe, by names no other circuit, person or
# everyday word uses. Left out on purpose: Copse, Stowe, Abbey, Club, Spoon,
# Dunlop, Casino, Tabac, Portier, Swimming Pool, La Source, Bus Stop, Ascari,
# Massenet, Curva Grande and Brooklands (also a circuit).
_CORNER_ALIASES = {
    "parabolica": "monza",
    "curva alboreto": "monza",
    "lesmo": "monza",
    "rettifilo": "monza",
    "roggia": "monza",
    "eau rouge": "spa",
    "raidillon": "spa",
    "kemmel": "spa",
    "les combes": "spa",
    "pouhon": "spa",
    "blanchimont": "spa",
    "130r": "suzuka",
    "degner": "suzuka",
    "spoon curve": "suzuka",
    "casio triangle": "suzuka",
    "maggotts": "silverstone",
    "becketts": "silverstone",
    "luffield": "silverstone",
    "sainte devote": "monaco",
    "mirabeau": "monaco",
    "fairmont hairpin": "monaco",
    "nouvelle chicane": "monaco",
    "rascasse": "monaco",
    "anthony noghes": "monaco",
}


def _norm(text: str) -> str:
    """Lowercase, strip accents, and collapse punctuation to single spaces."""
    # Phones type curly apostrophes, and "what's" is "what s" with those too
    text = text.replace("\u2019", "'").replace("\u2018", "'")
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.lower()).strip()


@dataclass
class _AliasTable:
    to_ref: dict[str, str] = field(default_factory=dict)
    # Aliases that resolve classifier output but that a scan skips, unless
    # one of ``race_name_words`` follows them
    weak: set[str] = field(default_factory=set)
    race_name_words: tuple[str, ...] = ()
    _ambiguous: set[str] = field(default_factory=set)

    def add(
        self, ref: str, aliases: Iterable[str | None], *, weak: bool = False
    ) -> None:
        for raw in aliases:
            if not raw:
                continue
            alias = _norm(raw)
            if len(alias) < _MIN_ALIAS_LEN and alias not in _SHORT_ALIASES:
                if alias != _norm(ref):
                    continue
            if alias in self._ambiguous:
                continue
            existing = self.to_ref.get(alias)
            if existing and existing != ref:
                # Two entities share this alias: trust neither
                del self.to_ref[alias]
                self.weak.discard(alias)
                self._ambiguous.add(alias)
            elif existing is None:
                self.to_ref[alias] = ref
                if weak:
                    self.weak.add(alias)
            elif not weak:
                # The same entity also uses this alias unambiguously
                # (circuit "monaco" in the country Monaco)
                self.weak.discard(alias)

    def resolve(self, value: object) -> str | None:
        if not isinstance(value, str) or not value.strip():
            return None
        return self.to_ref.get(_norm(value))

    def mentions(self, padded: str, ref: str) -> bool:
        """True when space-padded normalized text holds any alias of ``ref``,
        weak ones included ("monaco" names the circuit here)."""
        return any(
            alias_ref == ref and f" {alias} " in padded
            for alias, alias_ref in self.to_ref.items()
        )

    def find_and_strip(self, padded: str) -> tuple[list[str], str]:
        """Find whole-word aliases in space-padded normalized text.

        Weak aliases are skipped unless a race-name word follows them.
        Returns the refs found and the text with those aliases blanked out,
        so a later table can't match inside them ("red bull" in "red bull
        ring"). Longest aliases go first.
        """
        found: list[str] = []
        for alias in sorted(self.to_ref, key=len, reverse=True):
            needle = f" {alias} "
            if needle not in padded:
                continue
            if alias in self.weak and not any(
                f" {alias} {word} " in padded for word in self.race_name_words
            ):
                continue
            ref = self.to_ref[alias]
            if ref not in found:
                found.append(ref)
            padded = padded.replace(needle, " " * len(needle))
        return found, padded


_A_YEAR = r"(?:19[5-9]\d|20[0-9]\d)"
_YEAR = re.compile(rf"\b({_A_YEAR})\b")
# "Since 2018" is every year from then on, and so it is with a few words between:
# "since the start of 2018", "since mid-2018", "since Hamilton's 2018 win", "since I
# started watching in 2018". A comma or a new clause, and the year is another part's.
# When it isn't clear, it's every year: that search still finds one race, and a search
# of one year never finds the others
_WORD = (
    rf"(?!{_A_YEAR}\b|(?:who|what|which|when|where|how|why|did|do|does|and|but|tell"
    r"|explain|describe|compare)\b)"
    r"[^\s.,;:?!]+\s+"
)
_SINCE = re.compile(
    rf"\bsince\s+(?:{_WORD}){{0,8}}?(?:[a-z]+(?:-|,\s+))?({_A_YEAR})\b", re.IGNORECASE
)
# "Since last year" is that year and this one
_SINCE_LAST = re.compile(
    rf"\bsince\s+(?:{_WORD}){{0,8}}?(?:last|previous)\s+(?:year|season)\b",
    re.IGNORECASE,
)
# "Since I missed the 2021 race, who won it?", "since I'm new": because, and its year is
# the one asked about
_BECAUSE = re.compile(
    r"\bsince(?=\s+(?:(?:i|we|you|it|there)\s+(?:just\s+)?(?:miss(?:ed)?|skipped|slept"
    r"|forgot|never|cannot|(?:did|do|could|ca|was|were|have|had)n['\u2019]?t"
    r"|(?:was|were|is)\s+(?:not|no|away|busy|asleep))"
    r"|i['\u2019]?m|i\s+am|(?:you|we|they)['\u2019]re|(?:you|we|they)\s+are)\b)",
    re.IGNORECASE,
)
# Where a range stops, or the years left out of it, anywhere beside its "since": "up to
# 2022", "apart from 2019 and 2020". Part of the range, not the year asked about
_YEARS_MORE = (
    rf"{_A_YEAR}\b(?:(?:\s*[,&/\u2013-]\s*|\s+)(?:(?:and|or|to)\s+)?{_A_YEAR}\b)*"
)
_RANGE_REST = re.compile(
    r"\b(?:until|till?|up to|through|apart from|aside from|except(?: for)?|excluding"
    r"|besides|other than|not counting|not including|ignoring|leaving out|without"
    rf"|but not)\s+(?:and\s+including\s+)?(?:{_WORD}){{0,3}}?(?:[a-z]+-)?{_YEARS_MORE}",
    re.IGNORECASE,
)
# "Since 2018 to 2022": a bare "to" is one only right after its "since"
_TO = re.compile(rf"\s+(?:season\s+)?to\s+(?:the\s+)?{_A_YEAR}\b", re.IGNORECASE)
# A range that runs up to now, or to last year, in normalized text.
# Or one with that year left out of it
_UP_TO_NOW = re.compile(
    r"\b(?:until|till?|to|up to|through|before|and|even|including|apart from"
    r"|aside from|except(?: for)?|excluding|besides|other than|not counting"
    r"|not including|ignoring|leaving out|without|but not)"
    r"(?: the)?(?: (?:start|end|races?|winners?|results?)(?: (?:of|from|in|at))?)?"
    r"(?: the)? (?:last|previous|this|current) (?:year|season)\b"
    r"|\b(?:last|previous|this|current) (?:year|season) (?:included|excluded|aside)\b"
)
# Years relative to today, in normalized text ("last year's" reads "last year s")
_RELATIVE_YEAR = re.compile(r"\b(last|previous|this|current) (?:year|season)\b")
# A question across a race's history keeps every season. Lap times are one
# race's, and only "the first <race>" is its first running, not its first lap.
# "Every", "the last five" and "past" count only before years, races or
# winners, and never across one race's laps, cars or moves: "every lap of the
# Monaco GP", "the last few laps" and "got past two cars" are one race's, and
# "the last Abu Dhabi GP" is its latest running.
_COUNT = r"(?:\d+|two|three|four|five|six|seven|eight|nine|ten|few)"
_GAP = (
    r"(?: (?!(?:of|in|at|on|during|from|for|to|with|by|laps?|corners?|turns?"
    r"|sectors?|stints?|cars?|drivers?|teams?|overtakes?|moves?|pit|stops?"
    r"|tyres?|tires?)\b)\w+){0,4}?"
)
_PAST_RUNNINGS = (
    r"(?:years|seasons|races|editions|winners|results|runnings|grands prix|gps)"
)
_HISTORY = re.compile(
    r"\b(?:most|ever|history|historic|historical|records?|(?<!lap )times"
    r"|inaugural|all time|first time|last time|winners"
    r"|over the years|through the years|in the past"
    r"|every" + _GAP + r" (?:years?|seasons?|races?|editions?|winners?|runnings?"
    r"|grand prix|gps?)"
    r"|(?:last|past|previous) "
    + _COUNT
    + _GAP
    + r" (?:"
    + _PAST_RUNNINGS
    + r"|grand prix|gp)"
    # How a race usually goes: "how often does pole win", "is it hard to pass". In the
    # past tense it's one race's ("how hard was it to pass")
    r"|usually|normally|typically|generally|tends? to"
    r"|how often (?:do|does|is|are|has|have)"
    r"|is it (?:\w+ ){0,2}(?:hard|difficult|easy|tough|possible) to (?:pass|overtake)"
    r"|how (?:hard|difficult|easy|tough) is"
    r" (?:it to (?:pass|overtake)|passing|overtaking)"
    r"|can (?:you|they|anyone|cars|drivers) (?:\w+ )?(?:pass|overtake)"
    r"|is (?:passing|overtaking)(?: \w+){0,6} (?:hard|difficult|easy|tough|possible)"
    r"|(?:past|previous)" + _GAP + r" " + _PAST_RUNNINGS + r")\b"
    r"|\bfirst(?: \w+){0,3} (?:grand prix|gp)\b"
)
# How a race usually goes, asked with "do" or "does": "does pole win", "what does it
# take to win". Not "what did he do to win", nor a win already had ("how do you rate his
# win", "what does the Ferrari win mean"), which are one race's. A wording it misses
# costs little: the circuit's page of every running has a slot beside the latest race
_HABIT = re.compile(
    r"^(?!.* did )(?!.* s win\b)"
    r"(?!.* s (?:(?!(?:to|help) )\w+ ){1,5}win\b(?! (?:the|a|an|it|this|that)\b))"
    r"(?!.*(?<! decide)(?<! for) (?:the|his|her|their|this|that|my) win\b)"
    r"(?!.* win\b(?! (?:the|a|an|it)\b).* (?:mean|say|tell|show|prove|change|matter"
    r"|help|affect|decide|make|put|give)\b)"
    r".*\b(?:does|do)"
    r"(?! (?:to|(?:you|we) (?!(?:\w+ )?(?:need|have|win)\b)\w+)\b)(?: \w+){1,6}"
    r" (?:win|matter|help|count|decide)\b"
)


def _every_running(padded: str) -> bool:
    """Whether normalized text asks about a race's history, or how it usually goes."""
    return bool(_HISTORY.search(padded) or _HABIT.search(padded))


# A question about a race still to come means the next one, which has no race
# doc yet: "the latest one run" would be last year's. In normalized text
# ("who's" reads "who s"); a past-tense "who was on pole" stays the latest.
_UPCOMING = re.compile(
    r"\b(?:when (?:is|s|does|will)|what time (?:is|s|does|will)|will|going to"
    r"|the next|next (?:year|season|week|weekend)|upcoming|this weekend"
    r"|tomorrow|tonight|starts|start time|(?:is|s|be) on pole)\b"
)
# What makes "this season" the one still to come in the winter. Its own list,
# since _UPCOMING's "starts" and "the next" also tell of races already run ("how
# many starts has he made this season?"). A wording it misses costs little: the
# filter's season is one off, and with nothing stored it relaxes to the circuit.
_STILL_TO_COME = re.compile(
    r"\b(?:(?:when|what time|(?:what|which) (?:date|day)) (?:is|s|are|do|does|will)"
    r"|(?:when|what time) the\b.* starts|start time|what (?:is|s) the date"
    r"|will|ll|won t|going to|upcoming|this weekend|tomorrow|tonight)\b"
)
# A question about a season's titles or table, in normalized text
_TITLE_WORDS = re.compile(
    r"\b(?:titles?|championships?|champions?|standings|crown|wdc|wcc)\b"
)

# All a question about a title says when it's told by nothing else, in normalized text
_ONLY_A_TITLE = frozenset(
    "who which what how when is are was were s the a an of in for has have did do does"
    " won win wins winning winner got get take took clinched decided lead leads leading"
    " led top tops driver drivers constructor constructors team teams world"
    " formula f1 one 1 current currently reigning latest now right today tell me about"
    " show title titles championship championships champion champions standings crown"
    " wdc wcc table and".split()
)


def _utc_today() -> date:
    return datetime.now(UTC).date()


@dataclass
class EntityLinker:
    drivers: _AliasTable = field(default_factory=_AliasTable)
    teams: _AliasTable = field(default_factory=_AliasTable)
    circuits: _AliasTable = field(
        default_factory=lambda: _AliasTable(race_name_words=_RACE_NAME_WORDS)
    )
    # Earliest season with race documents; older questions skip race filters
    first_season: int = 2018
    # The newest season with a race doc, by circuit: a race named without a
    # year is the latest one run
    latest_races: dict[str, int] = field(default_factory=dict)
    # Seasons with a page of their own (knowledge/seasons/)
    season_pages: set[int] = field(default_factory=set)
    # Today's date, for "last year" and "this season"; tests and evals pin it
    today: Callable[[], date] = field(default=_utc_today)

    @property
    def is_empty(self) -> bool:
        """No names at all: a build that read empty tables links nothing."""
        return not (self.drivers.to_ref or self.teams.to_ref or self.circuits.to_ref)

    @classmethod
    def from_rows(
        cls,
        kb_metadata: Iterable[dict],
        drivers: Iterable[dict],
        constructors: Iterable[dict],
        circuits: Iterable[dict],
    ) -> EntityLinker:
        """Build alias tables for the refs that knowledge documents carry."""
        kb_drivers: set[str] = set()
        kb_teams: set[str] = set()
        kb_circuits: set[str] = set()
        seasons: set[int] = set()
        latest_races: dict[str, int] = {}
        season_pages: set[int] = set()
        for meta in kb_metadata:
            season = meta.get("season")
            if isinstance(season, int):
                seasons.add(season)
                circuit = meta.get("circuit_ref")
                if meta.get("category") == "race" and circuit:
                    latest_races[circuit] = max(
                        season, latest_races.get(circuit, season)
                    )
                if meta.get("category") == "season":
                    season_pages.add(season)
            if meta.get("driver_ref"):
                kb_drivers.add(meta["driver_ref"])
            if meta.get("constructor_ref"):
                kb_teams.add(meta["constructor_ref"])
            if meta.get("circuit_ref"):
                kb_circuits.add(meta["circuit_ref"])

        linker = cls(
            first_season=min(seasons) if seasons else 2018,
            latest_races=latest_races,
            season_pages=season_pages,
        )
        for d in drivers:
            if d["ref"] in kb_drivers:
                surname = d.get("surname") or ""
                linker.drivers.add(d["ref"], [f"{d.get('forename', '')} {surname}"])
                # The ref is usually the surname too ("stroll")
                for alias in (d["ref"], surname):
                    linker.drivers.add(
                        d["ref"], [alias], weak=_norm(alias) in _WORD_SURNAMES
                    )
        for c in constructors:
            if c["ref"] in kb_teams:
                linker.teams.add(c["ref"], [c["ref"], c.get("name")])
        for alias, ref in _EXTRA_TEAM_ALIASES.items():
            if ref in kb_teams:
                linker.teams.add(ref, [alias])
        for alias, ref in _WEAK_TEAM_ALIASES.items():
            if ref in kb_teams:
                linker.teams.add(ref, [alias], weak=True)

        kb_circuit_rows = [c for c in circuits if c["ref"] in kb_circuits]
        country_counts = Counter(_norm(c.get("country") or "") for c in kb_circuit_rows)
        for c in kb_circuit_rows:
            # A country names its only circuit when the classifier says so,
            # but "Is China a big market?" is not about Shanghai. The same
            # goes for refs that are countries or people ("monaco",
            # "villeneuve").
            country = _norm(c.get("country") or "")
            for alias in (c["ref"], c.get("name"), c.get("location")):
                plain = _norm(alias or "")
                weak = plain in _WORD_CIRCUIT_ALIASES or plain == country
                linker.circuits.add(c["ref"], [alias], weak=weak)
            if country and country_counts[country] == 1:
                linker.circuits.add(c["ref"], [country], weak=True)
        for alias, ref in _CORNER_ALIASES.items():
            if ref in kb_circuits:
                linker.circuits.add(ref, [alias])
        return linker

    @classmethod
    def from_db(cls, db: Client) -> EntityLinker:
        """Read the knowledge-base refs and entity names from Supabase."""
        meta = fetch_all(
            lambda: db.table("knowledge_chunks").select("id, metadata").order("id")
        )
        drivers = fetch_all(
            lambda: db.table("drivers").select("id, ref, forename, surname").order("id")
        )
        constructors = (
            db.table("constructors").select("id, ref, name").limit(1000).execute().data
        )
        circuits = (
            db.table("circuits")
            .select("id, ref, name, location, country")
            .limit(1000)
            .execute()
            .data
        )
        linker = cls.from_rows(
            (row.get("metadata") or {} for row in meta),
            drivers,
            constructors,
            circuits,
        )
        logger.info(
            "Entity linker ready: %d driver, %d team, %d circuit aliases",
            len(linker.drivers.to_ref),
            len(linker.teams.to_ref),
            len(linker.circuits.to_ref),
        )
        return linker

    def link(self, intent: dict, question: str) -> dict:
        """Return a copy of ``intent`` with valid refs and a usable filter.

        Entities come from the classifier, repaired to knowledge-base refs,
        and from unambiguous names in the question (the classifier doesn't
        know the 2026 newcomers). One entity of a kind becomes the filter;
        several mean a comparison, which entity searches cover instead.
        ``circuit_profile`` names the circuit whose profile needs a slot,
        when the filter's season came from the question or the linker rather
        than the classifier; else it is None. ``circuit_records`` names it when
        the season is a guess (the question has no year, or counts from one): its
        page of every running since 2018 needs a slot too, or a question about how
        the race usually goes, read as one race's, would never see it.
        ``latest_race`` says the season
        is the circuit's latest race, chosen because the question named the
        race without a year. ``season_page`` is the season whose own page
        needs a slot, or None. ``circuits_said`` are the ones the question's own
        words name, without those only the classifier gave.
        """
        raw_filter = intent.get("metadata_filter")
        raw_filter = raw_filter if isinstance(raw_filter, dict) else {}
        raw_entities = intent.get("entities")
        raw_entities = raw_entities if isinstance(raw_entities, dict) else {}

        named_drivers = _resolve_list(self.drivers, raw_entities.get("drivers"))
        named_teams = _resolve_list(self.teams, raw_entities.get("teams"))
        named_circuits = _resolve_list(self.circuits, raw_entities.get("circuits"))

        # Circuits first, then teams, then drivers, each on what the previous
        # scan left, so "Red Bull Ring" doesn't also mean the Red Bull team.
        question_text = f" {_norm(question)} "
        found_circuits, text = self.circuits.find_and_strip(question_text)
        found_teams, text = self.teams.find_and_strip(text)
        found_drivers, _ = self.drivers.find_and_strip(text)

        drivers = _merge(named_drivers, found_drivers)
        teams = _merge(named_teams, found_teams)
        circuits = _merge(named_circuits, found_circuits)

        circuit_ref = self.circuits.resolve(raw_filter.get("circuit_ref"))
        if (
            circuit_ref
            and len(found_circuits) == 1
            and found_circuits[0] != circuit_ref
            and found_circuits[0] in _corner_circuits(question_text)
            and not self.circuits.mentions(question_text, circuit_ref)
            and not _names_a_race(question_text)
        ):
            # The question names one circuit, by a corner the classifier
            # doesn't know, and never the classifier's circuit ("Is Blanchimont
            # taken flat out?" filed under Monaco): the corner wins. Only a
            # corner, and never beside a race name: "the Japanese GP" names
            # Suzuka with no alias to show it, so "Was the Japanese GP faster
            # than the Parabolica?" is a comparison. Both circuits keep their
            # entity searches.
            circuit_ref = found_circuits[0]
        circuit_ref = circuit_ref or (circuits[0] if len(circuits) == 1 else None)
        driver_ref = self.drivers.resolve(raw_filter.get("driver_ref")) or (
            drivers[0] if len(drivers) == 1 else None
        )
        team_ref = self.teams.resolve(raw_filter.get("constructor_ref")) or (
            teams[0] if len(teams) == 1 else None
        )

        season = raw_filter.get("season")
        if not isinstance(season, int) or isinstance(season, bool):
            season = None
        since, stated_years, since_last = _years_in(question)
        relative_years = self._relative_years(question_text)
        page_years = relative_years
        if since and _UP_TO_NOW.search(question_text):
            relative_years = set()
        if since_last and len(relative_years) == 1:
            since |= relative_years
            relative_years = set()
        if since:
            # Beside "since 2018", another year is the one asked about only when the
            # classifier picked it too: wordings for the end of a range never run out.
            # "Last year" stays, since the classifier can't know which year that is,
            # but not when it's compared with such a year
            picked = _classifier_season(raw_filter, raw_entities, but=since)
            unpicked = stated_years - {picked} - relative_years
            if _beside_last_year(question) & unpicked:
                relative_years = set()
            stated_years &= {picked}
        question_years = stated_years | relative_years
        years_on = bool(since) and not question_years
        if isinstance(season, int) and season in since - question_years:
            season = None
        latest_race = bool(
            circuit_ref
            and not question_years
            and not years_on
            and set(circuits) <= {circuit_ref}
            and _names_a_race(question_text)
            and not _every_running(question_text)
            and not _UPCOMING.search(question_text)
            and circuit_ref in self.latest_races
        )
        if latest_race:
            # "The Abu Dhabi Grand Prix" is the latest one run. A season the
            # classifier gave is a guess, however old: the question has no
            # year in it
            season = self.latest_races[circuit_ref]
        elif years_on:
            season = None
        elif (
            circuit_ref
            and not question_years
            and _names_a_race(question_text)
            and _UPCOMING.search(question_text)
        ):
            # A race still to come isn't stored yet, and a season the
            # classifier gave is a guess (2023, for Abu Dhabi): the circuit's
            # races and the race calendar answer it
            season = None
        elif circuit_ref and not question_years and _every_running(question_text):
            # How a circuit's races go, and the question has no year in it: a season
            # the classifier gave is a guess, and would hide the others
            season = None
        elif len(relative_years) > 1:
            # "This year" beside "last year" is two seasons: a single one the
            # classifier gave is a guess, and would hide one of them
            season = None
        # The question's own years, else the season chosen so far: a season
        # the classifier guessed for "last year" (say 2017) mustn't drop the
        # circuit that year names
        years = question_years or ({season} if isinstance(season, int) else set())
        if any(y < self.first_season for y in years | (since if years_on else set())):
            # No race docs that old: let unfiltered search find the history
            circuit_ref = None
        season_from_question = False
        if len(question_years) == 1 and (
            not isinstance(season, int) or not stated_years
        ):
            # The classifier sometimes drops a season the question states, and
            # it can't know what "last year" means: it doesn't know the date
            season = next(iter(question_years))
            season_from_question = True

        metadata_filter: dict = {}
        if circuit_ref:
            metadata_filter["circuit_ref"] = circuit_ref
            if isinstance(season, int):
                metadata_filter["season"] = season
        elif driver_ref and len(drivers) <= 1:
            metadata_filter["driver_ref"] = driver_ref
        elif team_ref and len(teams) <= 1 and not drivers:
            metadata_filter["constructor_ref"] = team_ref

        seasons = raw_entities.get("seasons")
        # The latest race's season is the linker's own; any other comes from
        # the classifier
        page_season = (
            season if latest_race else _classifier_season(raw_filter, raw_entities)
        )
        if not latest_race and set(question_text.split()) <= _ONLY_A_TITLE:
            # "Who won the championship?" is the newest one: the classifier doesn't
            # know the date. A question that says more ("his first title", "the year
            # Covid came") gives its season something to go by
            page_season = None
        return {
            **intent,
            "metadata_filter": metadata_filter,
            "circuit_profile": circuit_ref
            if (season_from_question or latest_race) and "season" in metadata_filter
            else None,
            "circuit_records": circuit_ref
            if (since or not question_years) and "season" in metadata_filter
            else None,
            "latest_race": latest_race,
            "circuits_said": found_circuits,
            # A "last year" that isn't the filter's still names its season's page
            "season_page": None
            if years_on and not page_years
            else self._season_page(
                question_text, question_years or page_years, page_season
            ),
            "entities": {
                "drivers": drivers,
                "teams": teams,
                "circuits": circuits,
                "seasons": seasons if isinstance(seasons, list) else [],
            },
        }

    def _relative_years(self, padded: str) -> set[int]:
        """Years that normalized text names relative to today: "last year" and
        "last season" are the calendar year before, "this season" this one, or
        the newest with a race doc until this one has its first. Side by side
        they're two seasons, so "last" is then the one before "this"."""
        this_year = self.today().year
        newest = max(self.latest_races.values(), default=this_year)
        to_come = _STILL_TO_COME.search(padded)
        this_season = this_year if to_come else min(this_year, newest)
        words = set(_RELATIVE_YEAR.findall(padded))
        this, last = words & {"this", "current"}, words & {"last", "previous"}
        if this and last:
            return {this_season, this_season - 1}
        return {this_season} if this else {this_year - 1} if last else set()

    def _season_page(
        self, padded: str, question_years: set[int], other_season: int | None
    ) -> int | None:
        """The season whose own page a title or standings question needs.

        The year in the question (stated or relative), else ``other_season``
        (a latest race's, or the classifier's when the question says more than a
        title), else the newest page. A season
        with no page names none: "How did Hamilton win his first title?" (2008)
        mustn't get the newest season's page, about someone else.
        """
        if not self.season_pages or not _TITLE_WORDS.search(padded):
            return None
        if question_years:
            if len(question_years) > 1:
                return None
            season = next(iter(question_years))
        elif other_season is not None:
            season = other_season
        else:
            season = max(self.season_pages)
        return season if season in self.season_pages else None


def _years_in(question: str) -> tuple[set[int], set[int], bool]:
    """The years a question counts from ("since 2018"), the other years it names, and
    whether it counts from last year."""
    text = _BECAUSE.sub(" because", question)
    since: set[int] = set()
    rest, at = "", 0
    for found in _SINCE.finditer(text):
        since.add(int(found[1]))
        rest += text[at : found.start()] + " "
        to = _TO.match(text, found.end())
        at = to.end() if to else found.end()
    rest += text[at:]
    if since:
        rest = _RANGE_REST.sub(" ", rest)
    others = {int(y) for y in _YEAR.findall(rest)}
    return since, others, bool(_SINCE_LAST.search(text))


def _beside_last_year(question: str) -> set[int]:
    """The years in the same sentence as a "last year" or "this season"."""
    return {
        int(year)
        for sentence in re.split(r"[.!?;]\s", question)
        if _RELATIVE_YEAR.search(f" {_norm(sentence)} ")
        for year in _YEAR.findall(sentence)
    }


def _classifier_season(
    raw_filter: dict, raw_entities: dict, but: Set[int] = frozenset()
) -> int | None:
    """The one season the classifier gave: its filter's, else its only entity, the
    years in ``but`` aside."""
    season = raw_filter.get("season")
    if isinstance(season, int) and not isinstance(season, bool):
        return season
    named = raw_entities.get("seasons")
    found = {
        s
        for s in (named if isinstance(named, list) else [])
        if isinstance(s, int) and not isinstance(s, bool) and s not in but
    }
    return next(iter(found)) if len(found) == 1 else None


_RACE_WORDS = (" gp ", " grand prix ")


def _names_a_race(padded: str) -> bool:
    """Whether the padded, normalised text names a race ("the Japanese GP")."""
    return any(word in padded for word in _RACE_WORDS)


def _corner_circuits(padded: str) -> set[str]:
    """Circuits whose corners space-padded normalized text names."""
    return {
        ref for alias, ref in _CORNER_ALIASES.items() if f" {_norm(alias)} " in padded
    }


def _resolve_list(table: _AliasTable, values: object) -> list[str]:
    """Repair a classifier-provided list of names to known refs."""
    refs: list[str] = []
    for value in values if isinstance(values, list) else []:
        ref = table.resolve(value)
        if ref and ref not in refs:
            refs.append(ref)
    return refs


def _merge(first: list[str], second: list[str]) -> list[str]:
    return first + [ref for ref in second if ref not in first]
