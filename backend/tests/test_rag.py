"""Tests for the RAG pipeline: chunker, prompt builder, knowledge level, retriever."""

import asyncio
import json
import re
import time
from datetime import date
from pathlib import Path
from typing import Self
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.api.routes.chat import _detect_knowledge_level
from app.config import settings
from app.llm.base import LLMError, Message
from app.rag.chunker import chunk_markdown
from app.rag.entities import EntityLinker
from app.rag.prompt import POINTS_SYSTEM, SYSTEM_PROMPT, build_rag_prompt
from app.rag.query_embedder import EmbeddingUnavailable
from app.rag.retriever import RaceRef, RetrievedChunk, Retriever
from app.schedule import RoundSchedule

# ---------------------------------------------------------------------------
# Chunker tests
# ---------------------------------------------------------------------------


class TestChunker:
    def test_simple_markdown(self, tmp_path: Path) -> None:
        md = tmp_path / "test.md"
        section = (
            "This is a test section with enough words to pass"
            " the minimum token filter for chunking purposes."
        )
        md.write_text(
            f"---\ncategory: test\n---\n\n## Section One\n\n{section}\n\n"
            f"## Section Two\n\n{section} And some more words here.\n"
        )
        chunks = chunk_markdown(md)
        assert len(chunks) == 2
        assert chunks[0]["metadata"]["category"] == "test"
        assert "test section" in chunks[0]["content"]

    def test_frontmatter_parsing(self, tmp_path: Path) -> None:
        md = tmp_path / "test.md"
        bio = (
            "Lewis Hamilton is a seven-time world champion"
            " from Stevenage England who has won more races"
            " than any other driver in history."
        )
        md.write_text(
            f"---\ncategory: driver\ndriver_ref: hamilton\n"
            f"knowledge_level: all\n---\n\n## Bio\n\n{bio}\n"
        )
        chunks = chunk_markdown(md)
        assert len(chunks) == 1
        assert chunks[0]["metadata"]["driver_ref"] == "hamilton"
        assert chunks[0]["metadata"]["knowledge_level"] == "all"
        assert chunks[0]["token_count"] > 0

    def test_empty_body_returns_no_chunks(self, tmp_path: Path) -> None:
        md = tmp_path / "empty.md"
        md.write_text("---\ncategory: test\n---\n\n")
        assert chunk_markdown(md) == []

    def test_no_frontmatter(self, tmp_path: Path) -> None:
        md = tmp_path / "plain.md"
        content = (
            "This is a reasonably long piece of content"
            " that should be enough tokens to pass the"
            " minimum filter threshold for chunking."
        )
        md.write_text(f"## Title\n\n{content}\n")
        chunks = chunk_markdown(md)
        assert len(chunks) == 1
        assert chunks[0]["metadata"] == {}

    def test_source_is_relative_path(self, tmp_path: Path) -> None:
        subdir = tmp_path / "knowledge" / "circuits"
        subdir.mkdir(parents=True)
        md = subdir / "monza.md"
        content = (
            "Monza is known as the Temple of Speed and is"
            " one of the fastest circuits on the Formula 1"
            " calendar with long straights and low downforce."
        )
        md.write_text(f"---\ncategory: circuit\n---\n\n## Layout\n\n{content}\n")
        chunks = chunk_markdown(md)
        assert chunks[0]["source"] == "circuits/monza.md"

    def test_long_section_splits_with_overlap(self, tmp_path: Path) -> None:
        # Create a section with >500 tokens to trigger windowing
        words = " ".join(f"word{i}" for i in range(600))
        md = tmp_path / "long.md"
        md.write_text(f"---\ncategory: test\n---\n\n## Long Section\n\n{words}\n")
        chunks = chunk_markdown(md)
        assert len(chunks) >= 2  # Should be split into multiple windows

    def test_a_short_section_joins_the_next_one(self, tmp_path: Path) -> None:
        # A driver doc's title and overview are under 20 words each, and the
        # 20-word floor used to drop both, current team included
        stats = " ".join(f"stat{i}" for i in range(30))
        md = tmp_path / "norris.md"
        md.write_text(
            "---\ncategory: driver\n---\n\n# Lando Norris — Driver Profile\n\n"
            "## Overview\n\n**Full Name:** Lando Norris\n**Current Team:** McLaren\n\n"
            f"## Statistics\n\n{stats}\n"
        )
        chunks = chunk_markdown(md)
        assert len(chunks) == 1
        text = chunks[0]["content"]
        assert text.startswith("# Lando Norris — Driver Profile")
        assert "## Overview" in text and "McLaren" in text
        assert "## Statistics" in text and "stat29" in text

    def test_a_short_last_section_joins_the_one_before(self, tmp_path: Path) -> None:
        results = " ".join(f"result{i}" for i in range(30))
        md = tmp_path / "race.md"
        md.write_text(
            f"---\ncategory: race\n---\n\n## Results\n\n{results}\n\n"
            "## Pit Strategy\n\n15 drivers on 1-stop, 4 on 2-stop\n"
        )
        chunks = chunk_markdown(md)
        assert len(chunks) == 1
        assert chunks[0]["content"].startswith("## Results")
        assert chunks[0]["content"].endswith(
            "## Pit Strategy\n\n15 drivers on 1-stop, 4 on 2-stop"
        )

    def test_sections_long_enough_stay_apart(self, tmp_path: Path) -> None:
        words = " ".join(f"w{i}" for i in range(25))
        md = tmp_path / "doc.md"
        md.write_text(f"## One\n\n{words}\n\n## Two\n\n{words}\n")
        chunks = chunk_markdown(md)
        assert [c["content"].split("\n")[0] for c in chunks] == ["## One", "## Two"]

    def test_a_long_sections_last_words_are_never_dropped(self, tmp_path: Path) -> None:
        # A window ending under 50 words before the section's end used to drop
        # those words; folding a short section in can make a section that long
        for body_words in (501, 520, 549, 550, 600, 1049):
            words = " ".join(f"w{i}" for i in range(body_words))
            md = tmp_path / f"long{body_words}.md"
            md.write_text(f"## Long\n\n{words}\n")
            text = " ".join(c["content"] for c in chunk_markdown(md))
            assert f"w{body_words - 1}" in text.split(), body_words

    def test_a_folded_section_keeps_the_last_words_of_the_next(
        self, tmp_path: Path
    ) -> None:
        stats = " ".join(f"s{i}" for i in range(490))
        md = tmp_path / "doc.md"
        md.write_text(
            "## Overview\n\nten words of overview text for this driver here\n\n"
            f"## Statistics\n\n{stats}\n"
        )
        text = " ".join(c["content"] for c in chunk_markdown(md))
        assert "s489" in text.split()
        assert "overview" in text.split()

    def test_a_short_section_before_a_long_one_keeps_its_windows_headed(
        self, tmp_path: Path
    ) -> None:
        # flags-and-penalties: a title-only preamble before a 600-word section
        flags = " ".join(f"f{i}" for i in range(620))
        md = tmp_path / "flags.md"
        md.write_text(
            "# Flags and Penalties — How F1 Polices the Track\n\n"
            f"## Flag Signals\n\n{flags}\n"
        )
        chunks = chunk_markdown(md)
        assert len(chunks) == 2
        assert all(c["content"].startswith("## Flag Signals") for c in chunks)
        assert "# Flags and Penalties" in chunks[0]["content"]
        assert "f619" in chunks[-1]["content"].split()

    def test_a_doc_under_20_words_in_all_still_gives_no_chunk(
        self, tmp_path: Path
    ) -> None:
        md = tmp_path / "tiny.md"
        md.write_text("# Tiny\n\n## Note\n\nToo short to index.\n")
        assert chunk_markdown(md) == []


# ---------------------------------------------------------------------------
# Prompt builder tests
# ---------------------------------------------------------------------------


class TestPromptBuilder:
    def test_basic_prompt_structure(self) -> None:
        messages = build_rag_prompt(
            query="What is DRS?",
            chunks=[{"content": "DRS info", "source": "glossary.md"}],
        )
        assert messages[0].role == "system"
        assert SYSTEM_PROMPT in messages[0].content
        assert "DRS info" in messages[0].content
        assert messages[-1].role == "user"
        assert messages[-1].content == "What is DRS?"

    def test_context_block_with_sources(self) -> None:
        chunks = [
            {"content": "Chunk one", "source": "a.md"},
            {"content": "Chunk two", "source": "b.md"},
        ]
        messages = build_rag_prompt(query="test", chunks=chunks)
        sys_content = messages[0].content
        assert "[Source: a.md]" in sys_content
        assert "[Source: b.md]" in sys_content
        assert "<context>" in sys_content
        assert "</context>" in sys_content

    def test_standings_injection(self) -> None:
        messages = build_rag_prompt(
            query="test",
            chunks=[],
            standings_context="P1. Verstappen — 400 pts",
        )
        assert "Verstappen" in messages[0].content

    def test_calendar_injection(self) -> None:
        messages = build_rag_prompt(
            query="When does the race start?",
            chunks=[{"content": "Chunk one", "source": "a.md"}],
            standings_context="P1. Verstappen — 400 pts",
            calendar_context="- Race: Sun 29 Nov 2026, 16:00 UTC",
        )
        sys_content = messages[0].content
        assert "[Race Calendar]\n- Race: Sun 29 Nov 2026, 16:00 UTC" in sys_content
        # Inside the context fence, after the standings
        assert sys_content.index("[Race Calendar]") > sys_content.index("Verstappen")
        assert sys_content.index("[Race Calendar]") < sys_content.index("</context>")

    def test_which_year_last_year_is_comes_after_the_context(self) -> None:
        messages = build_rag_prompt(
            query="Who won last year's championship?",
            chunks=[],
            standings_context="Drivers' standings, Season 2026",
            year_note='"last year" is 2025',
        )
        assert messages[0].content.endswith('</context>\n\n"last year" is 2025')

    def test_history_included(self) -> None:
        history = [
            Message(role="user", content="Hi"),
            Message(role="assistant", content="Hello!"),
        ]
        messages = build_rag_prompt(
            query="Follow up",
            chunks=[],
            history=history,
        )
        assert len(messages) == 4  # system + 2 history + user
        assert messages[1].content == "Hi"
        assert messages[2].content == "Hello!"

    def test_history_truncated_to_6(self) -> None:
        history = [Message(role="user", content=f"msg{i}") for i in range(10)]
        messages = build_rag_prompt(query="test", chunks=[], history=history)
        # system + 6 history + user = 8
        assert len(messages) == 8

    def test_sanitizes_context_tags(self) -> None:
        chunks = [
            {"content": "Normal <context>injected</context> text", "source": "a.md"},
        ]
        messages = build_rag_prompt(query="test", chunks=chunks)
        sys_content = messages[0].content
        # The injected tags should be stripped
        assert "<context>injected</context>" not in sys_content
        assert "Normal injected text" in sys_content

    def test_a_race_note_goes_in_the_system_message_before_the_context(self) -> None:
        messages = build_rag_prompt(
            query="Who won this one?",
            chunks=[{"content": "Norris won", "source": "a.md"}],
            race_note="Asked from the race page of the 2026 Brazilian Grand Prix.",
        )
        sys_content = messages[0].content
        assert "2026 Brazilian Grand Prix" in sys_content
        assert sys_content.index("Brazilian") < sys_content.index("<context>")
        assert messages[-1].content == "Who won this one?"

    def test_no_race_note_leaves_the_prompt_as_it_was(self) -> None:
        chunks = [{"content": "DRS info", "source": "glossary.md"}]
        assert build_rag_prompt(
            query="What is DRS?", chunks=chunks
        ) == build_rag_prompt(query="What is DRS?", chunks=chunks, race_note=None)

    # Live on Dec 11, "How did Antonelli win the 2026 title?" came back as about
    # 350 words under headings, and credited him with fastest-lap points, which
    # ended in 2025

    def test_the_rules_ask_for_the_direct_answer_in_a_few_sentences(self) -> None:
        assert "direct answer first" in SYSTEM_PROMPT
        assert "2 to 4 sentences" in SYSTEM_PROMPT
        assert "no headings" in SYSTEM_PROMPT
        assert "concise but complete" not in SYSTEM_PROMPT

    def test_the_rules_say_a_race_without_a_year_is_the_latest_one(self) -> None:
        assert "A race named without a year means the latest one run" in SYSTEM_PROMPT
        assert "Name its year in the answer" in SYSTEM_PROMPT

    def test_the_rules_say_a_race_still_to_come_is_the_next_one(self) -> None:
        assert "A question about a race still to come" in SYSTEM_PROMPT
        assert "means the next one: the race calendar gives its date" in SYSTEM_PROMPT

    def test_the_rules_cap_a_short_answer_and_ask_for_its_numbers(self) -> None:
        # Dec 11's local check: a 136-word race summary, and "Who's second
        # overall?" answered without his points
        assert "under 100 words" in SYSTEM_PROMPT
        assert "no headings and no lists" in SYSTEM_PROMPT
        assert "Back the answer with the numbers the context gives" in SYSTEM_PROMPT

    def test_the_rules_forbid_a_made_up_account_of_a_race(self) -> None:
        # Dec 11's local check: pit stops, an undercut and a late charge, none
        # of them in the race report, which gives only the grid and the result
        assert "Say how a race unfolded" in SYSTEM_PROMPT
        assert "only when the context says so" in SYSTEM_PROMPT
        assert "the report doesn't say how" in SYSTEM_PROMPT

    def test_the_standings_carry_the_points_system(self) -> None:
        messages = build_rag_prompt(
            query="How did Antonelli win the 2026 title?",
            chunks=[],
            standings_context="P1. Antonelli — 442 pts (6 wins)",
        )
        block = messages[0].content.split("[Current Championship Standings]\n")[1]
        assert block.startswith(f"P1. Antonelli — 442 pts (6 wins)\n{POINTS_SYSTEM}")
        assert "25-18-15-12-10-8-6-4-2-1" in POINTS_SYSTEM
        assert "8-7-6-5-4-3-2-1" in POINTS_SYSTEM
        assert "no point for the fastest lap" in POINTS_SYSTEM

    def test_no_standings_no_points_line(self) -> None:
        messages = build_rag_prompt(
            query="What is DRS?", chunks=[{"content": "DRS info", "source": "a.md"}]
        )
        assert POINTS_SYSTEM not in messages[0].content


# ---------------------------------------------------------------------------
# Knowledge level detection tests
# ---------------------------------------------------------------------------


class TestKnowledgeLevel:
    def test_beginner_detected(self) -> None:
        assert _detect_knowledge_level("What is DRS?") == "beginner"
        assert _detect_knowledge_level("Explain the rules") == "beginner"

    def test_expert_detected(self) -> None:
        assert (
            _detect_knowledge_level("How does degradation affect the undercut window?")
            == "expert"
        )

    def test_intermediate_default(self) -> None:
        assert _detect_knowledge_level("Who won the race?") == "intermediate"
        assert _detect_knowledge_level("How is Mercedes performing?") == "intermediate"


# ---------------------------------------------------------------------------
# Retriever tests (mocked dependencies)
# ---------------------------------------------------------------------------


class TestRetriever:
    @pytest.fixture()
    def mock_retriever(self) -> Retriever:
        db = MagicMock()
        llm = AsyncMock()
        embedder = MagicMock()
        embedder.embed_query.return_value = [0.1] * 768
        return Retriever(db=db, llm=llm, embedder=embedder)

    @pytest.mark.asyncio()
    async def test_classify_intent_parses_json(
        self,
        mock_retriever: Retriever,
    ) -> None:
        mock_retriever.llm.generate.return_value = (
            '{"intent": "factual", "entities": {"drivers": ["hamilton"],'
            ' "teams": [], "circuits": [], "seasons": []},'
            ' "metadata_filter": {"driver_ref": "hamilton"}}'
        )
        result = await mock_retriever.classify_intent("Tell me about Hamilton")
        assert result["intent"] == "factual"
        assert result["metadata_filter"]["driver_ref"] == "hamilton"

    @pytest.mark.asyncio()
    async def test_classify_intent_handles_code_fences(
        self,
        mock_retriever: Retriever,
    ) -> None:
        mock_retriever.llm.generate.return_value = (
            '```json\n{"intent": "explanation", "entities": {'
            '"drivers": [], "teams": [], "circuits": [], "seasons": []},'
            ' "metadata_filter": {}}\n```'
        )
        result = await mock_retriever.classify_intent("What is DRS?")
        assert result["intent"] == "explanation"

    @pytest.mark.asyncio()
    async def test_classify_intent_fallback_on_bad_json(
        self,
        mock_retriever: Retriever,
    ) -> None:
        mock_retriever.llm.generate.return_value = "not valid json at all"
        result = await mock_retriever.classify_intent("Something")
        assert result["intent"] == "unknown"
        assert result["metadata_filter"] == {}

    @pytest.mark.asyncio()
    async def test_vector_search_calls_rpc(
        self,
        mock_retriever: Retriever,
    ) -> None:
        mock_rpc = MagicMock()
        mock_rpc.execute.return_value = MagicMock(
            data=[
                {
                    "content": "test content",
                    "metadata": {"category": "test"},
                    "similarity": 0.9,
                    "source": "test.md",
                },
            ],
        )
        mock_retriever.db.rpc.return_value = mock_rpc

        with patch("app.rag.retriever.asyncio") as mock_asyncio:
            mock_asyncio.to_thread = AsyncMock(
                side_effect=lambda fn, *a, **kw: fn(*a, **kw)
                if not callable(fn) or a
                else fn(),
            )
            # Directly call the sync parts
            embedding = mock_retriever.embedder.embed_query("test")
            result = mock_retriever.db.rpc(
                "match_knowledge_chunks",
                {
                    "query_embedding": embedding,
                    "filter_metadata": {},
                    "match_count": 20,
                },
            ).execute()

        assert len(result.data) == 1
        assert result.data[0]["content"] == "test content"

    def test_reranked_chunk_dataclass(self) -> None:
        chunk = RetrievedChunk(
            content="test",
            metadata={},
            similarity=0.5,
            source="a.md",
        )
        assert chunk.content == "test"
        assert chunk.similarity == 0.5


# ---------------------------------------------------------------------------
# Retriever resilience (Phase 0: model swap, HF budget, full-text fallback)
# ---------------------------------------------------------------------------


def _chunk(source: str, similarity: float = 0.5, **meta: object) -> RetrievedChunk:
    return RetrievedChunk(
        content=source, metadata=meta, similarity=similarity, source=source
    )


def _row(source: str, similarity: float, **meta: object) -> dict:
    return {
        "content": source,
        "metadata": meta,
        "similarity": similarity,
        "source": source,
    }


def _intent_json(filter_: dict, **entities: list) -> str:
    return json.dumps(
        {
            "intent": "factual",
            "entities": {
                "drivers": entities.get("drivers", []),
                "teams": entities.get("teams", []),
                "circuits": entities.get("circuits", []),
                "seasons": entities.get("seasons", []),
            },
            "metadata_filter": filter_,
        }
    )


class FakeKnowledgeBase:
    """Answers match_knowledge_chunks the way Postgres does: containment
    filter, best similarity first, at most match_count rows."""

    def __init__(self, rows: list[dict], fail_on: list[dict] | None = None) -> None:
        self.rows = rows
        self.fail_on = fail_on or []
        self.filters: list[dict] = []

    def rpc(self, _name: str, params: dict) -> MagicMock:
        wanted = params["filter_metadata"]
        self.filters.append(wanted)
        if wanted in self.fail_on:
            raise RuntimeError("canceling statement due to statement timeout")
        matched = [
            r
            for r in self.rows
            if all(r["metadata"].get(k) == v for k, v in wanted.items())
        ]
        matched.sort(key=lambda r: r["similarity"], reverse=True)
        call = MagicMock()
        call.execute.return_value = MagicMock(data=matched[: params["match_count"]])
        return call


def _words(text: str) -> set[str]:
    return set(re.findall(r"\w+", text.lower()))


class LexicalKnowledgeBase(FakeKnowledgeBase):
    """Answers search_knowledge_text the way Postgres does: a row needs a word
    of the question. A read of the table itself filters by containment, in id
    (list) order, and is recorded in ``table_reads``."""

    def __init__(self, rows: list[dict], fail_table: bool = False) -> None:
        super().__init__(rows)
        self.fail_table = fail_table
        self.table_reads: list[dict] = []

    def rpc(self, name: str, params: dict) -> MagicMock:
        if name != "search_knowledge_text":
            return super().rpc(name, params)
        wanted = params["filter_metadata"]
        self.filters.append(wanted)
        words = _words(params["query_text"])
        matched = [
            r
            for r in self.rows
            if words & _words(r["content"])
            and all(r["metadata"].get(k) == v for k, v in wanted.items())
        ]
        call = MagicMock()
        call.execute.return_value = MagicMock(data=matched[: params["match_count"]])
        return call

    def table(self, name: str) -> "_TableRead":
        assert name == "knowledge_chunks"
        return _TableRead(self)


class _TableRead:
    """select().contains("metadata", ...).order("id").limit(n).execute()"""

    def __init__(self, kb: LexicalKnowledgeBase) -> None:
        self.kb = kb
        self.wanted: dict = {}
        self.count = 1000

    def select(self, _columns: str) -> Self:
        return self

    def contains(self, column: str, value: dict) -> Self:
        assert column == "metadata"
        self.wanted = value
        return self

    def order(self, column: str) -> Self:
        assert column == "id"
        return self

    def limit(self, count: int) -> Self:
        self.count = count
        return self

    def execute(self) -> MagicMock:
        self.kb.table_reads.append(self.wanted)
        if self.kb.fail_table:
            raise RuntimeError("canceling statement due to statement timeout")
        rows = [
            r
            for r in self.kb.rows
            if all(r["metadata"].get(k) == v for k, v in self.wanted.items())
        ]
        return MagicMock(data=rows[: self.count])


# In 2026 the "Bahrain Grand Prix" ran at Sepang. Older Bahrain races score
# higher on the word "Bahrain", which is what buried the 2026 race.
BAHRAIN_KB = [
    _row(
        "races/2026-r16-sepang.md",
        0.80,
        category="race",
        season=2026,
        circuit_ref="sepang",
    ),
    *(
        _row(
            f"races/2026-r{i:02d}-c{i}.md",
            0.70 - i / 100,
            category="race",
            season=2026,
            circuit_ref=f"c{i}",
        )
        for i in range(1, 6)
    ),
    *(
        _row(
            f"races/{y}-bahrain.md",
            0.85,
            category="race",
            season=y,
            circuit_ref="bahrain",
        )
        for y in (2019, 2020, 2021, 2024, 2025)
    ),
    _row("circuits/bahrain.md", 0.75, category="circuits", circuit_ref="bahrain"),
]
BAHRAIN_CIRCUITS = [
    {
        "ref": "bahrain",
        "name": "Bahrain International Circuit",
        "location": "Sakhir",
        "country": "Bahrain",
    },
    {
        "ref": "sepang",
        "name": "Sepang International Circuit",
        "location": "Kuala Lumpur",
        "country": "Malaysia",
    },
]

# A circuit question that names a season (#44): that season's race has fewer
# than 5 chunks, so the season-only search fills the list with other races
SUZUKA_KB = [
    *(
        {
            "content": f"2026 Japanese Grand Prix, part {i}",
            "metadata": {"category": "race", "season": 2026, "circuit_ref": "suzuka"},
            "similarity": 0.80 - i / 100,
            "source": "races/2026-r03-suzuka.md",
        }
        for i in range(4)
    ),
    *(
        _row(
            f"races/2026-r{i:02d}-c{i}.md",
            0.70 - i / 100,
            category="race",
            season=2026,
            circuit_ref=f"c{i}",
        )
        for i in (1, 2, 4, 5, 6)
    ),
    _row(
        "races/2025-r03-suzuka.md",
        0.82,
        category="race",
        season=2025,
        circuit_ref="suzuka",
    ),
    _row("circuits/suzuka.md", 0.60, category="circuits", circuit_ref="suzuka"),
]
SUZUKA_CIRCUITS = [
    {
        "ref": "suzuka",
        "name": "Suzuka International Racing Course",
        "location": "Suzuka",
        "country": "Japan",
    },
]

# Driver docs carry their team's constructor_ref, so a team search can
# surface a driver profile ahead of the team's own doc.
TEAMS_KB = [
    _row(
        "races/2026-r10-spa.md", 0.70, category="race", season=2026, circuit_ref="spa"
    ),
    _row(
        "races/2026-r14-madring.md",
        0.69,
        category="race",
        season=2026,
        circuit_ref="madring",
    ),
    _row(
        "races/2025-r21-interlagos.md",
        0.68,
        category="race",
        season=2025,
        circuit_ref="interlagos",
    ),
    _row("teams/mercedes.md", 0.67, category="team", constructor_ref="mercedes"),
    _row(
        "drivers/norris.md",
        0.66,
        category="driver",
        driver_ref="norris",
        constructor_ref="mclaren",
    ),
    _row(
        "drivers/russell.md",
        0.60,
        category="driver",
        driver_ref="russell",
        constructor_ref="mercedes",
    ),
    _row("teams/mclaren.md", 0.55, category="team", constructor_ref="mclaren"),
]
TEAMS_LINKER_ROWS = (
    [r["metadata"] for r in TEAMS_KB],
    [
        {"ref": "norris", "forename": "Lando", "surname": "Norris"},
        {"ref": "russell", "forename": "George", "surname": "Russell"},
    ],
    [{"ref": "mercedes", "name": "Mercedes"}, {"ref": "mclaren", "name": "McLaren"}],
    [],
)


class TestRetrieverResilience:
    @pytest.fixture()
    def retriever(self) -> Retriever:
        llm = AsyncMock()
        llm.generate.return_value = (
            '{"intent": "factual", "entities": {"drivers": [], "teams": [],'
            ' "circuits": [], "seasons": []}, "metadata_filter": {}}'
        )
        embedder = MagicMock()
        embedder.embed_query.return_value = [0.1] * 768
        return Retriever(db=MagicMock(), llm=llm, embedder=embedder)

    @pytest.mark.asyncio()
    async def test_classify_intent_asks_for_json_mode(
        self, retriever: Retriever
    ) -> None:
        await retriever.classify_intent("Who leads the 2026 title?")
        kwargs = retriever.llm.generate.call_args.kwargs
        assert kwargs["json_mode"] is True
        assert kwargs["max_tokens"] >= 512

    @pytest.mark.asyncio()
    async def test_classify_intent_survives_llm_failure(
        self, retriever: Retriever
    ) -> None:
        retriever.llm.generate.side_effect = LLMError("down", status_code=503)
        result = await retriever.classify_intent("Anything")
        assert result["intent"] == "unknown"
        assert result["metadata_filter"] == {}

    @pytest.mark.asyncio()
    async def test_a_slow_intent_model_is_given_up_on(self) -> None:
        # A rate-limited minute: Groq's SDK sleeps before retrying, so the call
        # hangs. Retrieval goes on without the classifier instead of waiting.
        async def hangs(*args, **kwargs) -> str:
            await asyncio.sleep(30)
            return '{"intent": "factual", "metadata_filter": {"season": 2026}}'

        llm = AsyncMock()
        llm.generate.side_effect = hangs
        retriever = Retriever(
            db=MagicMock(), llm=llm, embedder=MagicMock(), intent_timeout=0.05
        )
        start = time.perf_counter()
        result = await retriever.classify_intent("Who won in Qatar?")
        assert time.perf_counter() - start < 5
        assert result["intent"] == "unknown"
        assert result["metadata_filter"] == {}

    @pytest.mark.asyncio()
    async def test_no_time_limit_waits_for_the_intent_model(self) -> None:
        async def slow(*args, **kwargs) -> str:
            await asyncio.sleep(0.1)
            return '{"intent": "factual", "metadata_filter": {"season": 2026}}'

        llm = AsyncMock()
        llm.generate.side_effect = slow
        retriever = Retriever(
            db=MagicMock(), llm=llm, embedder=MagicMock(), intent_timeout=0
        )
        result = await retriever.classify_intent("Who won in Qatar?")
        assert result["intent"] == "factual"
        assert result["metadata_filter"] == {"season": 2026}

    def test_the_intent_time_limit_comes_from_settings(self, monkeypatch) -> None:
        monkeypatch.setattr(settings, "intent_timeout_seconds", 3.0)
        retriever = Retriever(db=MagicMock(), llm=AsyncMock(), embedder=MagicMock())
        assert retriever.intent_timeout == 3.0
        assert type(settings).model_fields["intent_timeout_seconds"].default == 8.0

    @pytest.mark.asyncio()
    async def test_classify_intent_rejects_non_object_json(
        self, retriever: Retriever
    ) -> None:
        retriever.llm.generate.return_value = "[1, 2, 3]"
        result = await retriever.classify_intent("Anything")
        assert result["intent"] == "unknown"

    @pytest.mark.asyncio()
    async def test_falls_back_to_fulltext_without_embeddings(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.db.rpc.return_value.execute.return_value = MagicMock(
            data=[
                {
                    "content": "Monza is the Temple of Speed.",
                    "metadata": {},
                    "source": "circuits/monza.md",
                    "rank": 0.4,
                }
            ]
        )
        chunks = await retriever.retrieve("Tell me about Monza")
        assert [c.source for c in chunks] == ["circuits/monza.md"]
        assert retriever.last_mode == "fulltext"
        retriever.db.rpc.assert_called_with(
            "search_knowledge_text",
            {
                "query_text": "Tell me about Monza",
                "match_count": 5,
                "filter_metadata": {},
            },
        )

    @pytest.mark.asyncio()
    async def test_fulltext_uses_the_intent_filter_then_tops_up(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.llm.generate.return_value = (
            '{"intent": "explanation", "entities": {"drivers": [], "teams":'
            ' ["mercedes"], "circuits": [], "seasons": []},'
            ' "metadata_filter": {"constructor_ref": "mercedes"}}'
        )
        profile = {
            "content": "Mercedes profile",
            "metadata": {},
            "source": "teams/mercedes.md",
            "rank": 1.0,
        }
        recap = {
            "content": "Suzuka recap",
            "metadata": {},
            "source": "races/2026-r03-suzuka.md",
            "rank": 0.9,
        }
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[profile]),
            MagicMock(data=[profile, recap]),
        ]

        chunks = await retriever.retrieve("Why is Mercedes so fast?")

        assert [c.source for c in chunks] == [
            "teams/mercedes.md",
            "races/2026-r03-suzuka.md",
        ]
        first_call = retriever.db.rpc.call_args_list[0]
        assert first_call.args[1]["filter_metadata"] == {"constructor_ref": "mercedes"}

    @pytest.mark.asyncio()
    async def test_fulltext_failure_returns_nothing(self, retriever: Retriever) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.db.rpc.side_effect = RuntimeError("function missing")
        chunks = await retriever.retrieve("Tell me about Monza")
        assert chunks == []
        assert retriever.last_mode == "none"

    @pytest.mark.asyncio()
    async def test_rerank_skipped_when_budget_is_spent(
        self, retriever: Retriever
    ) -> None:
        budget = MagicMock()
        budget.consume.return_value = False
        retriever.budget = budget
        chunks = [
            RetrievedChunk(content=f"c{i}", metadata={}, similarity=0.5, source=f"s{i}")
            for i in range(8)
        ]
        with patch.object(retriever, "_hf_rerank", new=AsyncMock()) as hf_rerank:
            result = await retriever.rerank("q", chunks, top_k=5)
        hf_rerank.assert_not_awaited()
        assert result == chunks[:5]
        assert retriever.reranked is False

    @pytest.mark.asyncio()
    async def test_vector_mode_reports_that_rerank_ran(
        self, retriever: Retriever
    ) -> None:
        rows = [
            {
                "content": f"chunk {i}",
                "metadata": {},
                "similarity": 0.9 - i / 100,
                "source": f"s{i}.md",
            }
            for i in range(8)
        ]
        retriever.db.rpc.return_value.execute.return_value = MagicMock(data=rows)
        retriever.rerank_enabled = True
        scores = AsyncMock(return_value=[float(i) for i in range(8)])
        with patch.object(retriever, "_hf_rerank", new=scores):
            chunks = await retriever.retrieve("Compare race pace")
        assert retriever.last_mode == "vector+rerank"
        assert chunks[0].content == "chunk 7"

    @pytest.mark.asyncio()
    async def test_rerank_can_be_switched_off(self, retriever: Retriever) -> None:
        rows = [
            {
                "content": f"chunk {i}",
                "metadata": {},
                "similarity": 0.9 - i / 100,
                "source": f"s{i}.md",
            }
            for i in range(8)
        ]
        retriever.db.rpc.return_value.execute.return_value = MagicMock(data=rows)
        retriever.rerank_enabled = False
        with patch.object(retriever, "_hf_rerank", new=AsyncMock()) as hf_rerank:
            chunks = await retriever.retrieve("Compare race pace")
        hf_rerank.assert_not_awaited()
        assert retriever.last_mode == "vector"
        assert chunks[0].content == "chunk 0"

    def test_comparisons_keep_both_injected_entities(
        self, retriever: Retriever
    ) -> None:
        generic = [_chunk(f"races/r{i}.md", 0.9) for i in range(5)]
        norris = _chunk("drivers/norris.md", driver_ref="norris")
        piastri = _chunk("drivers/piastri.md", driver_ref="piastri")
        result = retriever._ensure_entity_coverage(
            generic,
            {("driver_ref", "norris"): [norris], ("driver_ref", "piastri"): [piastri]},
            top_k=5,
        )
        sources = [c.source for c in result]
        assert "drivers/norris.md" in sources
        assert "drivers/piastri.md" in sources
        assert len(result) == 5

    def test_coverage_keeps_entities_that_ranked_organically(
        self, retriever: Retriever
    ) -> None:
        organic = _chunk("drivers/norris.md", driver_ref="norris")
        ranked = [_chunk(f"races/r{i}.md") for i in range(4)] + [organic]
        hits = {
            ("driver_ref", "norris"): [organic],
            ("driver_ref", "piastri"): [
                _chunk("drivers/piastri.md", driver_ref="piastri")
            ],
            ("driver_ref", "leclerc"): [
                _chunk("drivers/leclerc.md", driver_ref="leclerc")
            ],
        }
        sources = {c.source for c in retriever._ensure_entity_coverage(ranked, hits)}
        assert {
            "drivers/norris.md",
            "drivers/piastri.md",
            "drivers/leclerc.md",
        } <= sources

    def test_extra_chunks_of_a_covered_entity_make_room(
        self, retriever: Retriever
    ) -> None:
        # All five Bahrain chunks used to be protected, so Sepang never got in
        bahrain = [
            _chunk(f"races/{y}-bahrain.md", circuit_ref="bahrain")
            for y in range(2019, 2024)
        ]
        sepang = _chunk("races/2026-r16-sepang.md", circuit_ref="sepang")
        result = retriever._ensure_entity_coverage(
            bahrain,
            {("circuit_ref", "bahrain"): bahrain, ("circuit_ref", "sepang"): [sepang]},
        )
        sources = [c.source for c in result]
        assert len(result) == 5
        assert sources[0] == "races/2019-bahrain.md"  # the best cover stays
        assert "races/2026-r16-sepang.md" in sources

    def test_the_race_and_the_circuits_records_come_before_the_entities(
        self, retriever: Retriever
    ) -> None:
        # Every chunk is an entity's only one, and the race asked about has none
        race = _chunk("races/r3.md", circuit_ref="suzuka", season=2026)
        records = _chunk("records/suzuka.md", category="circuit_records")
        records.metadata["circuit_ref"] = "suzuka"
        ranked = [_chunk(f"drivers/d{i}.md", driver_ref=f"d{i}") for i in range(5)]
        hits = {
            ("filter", "suzuka 2026"): [race],
            ("circuit_records", "suzuka"): [records],
            **{("driver_ref", f"d{i}"): [ranked[i]] for i in range(5)},
        }
        assert retriever._ensure_entity_coverage(ranked, hits) == [
            *ranked[:3],
            race,
            records,
        ]

    def test_a_seasons_second_piece_waits_for_everyones_first(
        self, retriever: Retriever
    ) -> None:
        # Nothing needs the general chunks: they make room, not the season's second
        general = [_chunk(f"races/r{i}.md") for i in range(5)]
        season = [
            _chunk("seasons/2021-season.md", 0.6 - i / 10, category="season")
            for i in range(3)
        ]
        for piece in season:
            piece.metadata["season"] = 2021
        drivers = {
            ("driver_ref", ref): [_chunk(f"drivers/{ref}.md", driver_ref=ref)]
            for ref in ("max_verstappen", "hamilton")
        }
        result = retriever._ensure_entity_coverage(
            general, {("season_page", "2021"): season, **drivers}
        )
        assert [c.source for c in result] == [
            "races/r0.md",
            "seasons/2021-season.md",
            "drivers/max_verstappen.md",
            "drivers/hamilton.md",
            "seasons/2021-season.md",
        ]

    def test_the_only_chunk_of_an_entity_is_never_evicted(
        self, retriever: Retriever
    ) -> None:
        ranked = [_chunk(f"drivers/d{i}.md", driver_ref=f"d{i}") for i in range(5)]
        hits = {("driver_ref", f"d{i}"): [ranked[i]] for i in range(5)}
        hits[("driver_ref", "d5")] = [_chunk("drivers/d5.md", driver_ref="d5")]
        assert retriever._ensure_entity_coverage(ranked, hits) == ranked

    def test_a_driver_doc_does_not_cover_its_team(self) -> None:
        norris = _chunk(
            "drivers/norris.md",
            category="driver",
            driver_ref="norris",
            constructor_ref="mclaren",
        )
        team = _chunk("teams/mclaren.md", category="team", constructor_ref="mclaren")
        assert Retriever._covers(norris, "driver_ref", "norris")
        assert not Retriever._covers(norris, "constructor_ref", "mclaren")
        assert Retriever._covers(team, "constructor_ref", "mclaren")

    def test_refs_must_match_exactly(self) -> None:
        nurburgring = _chunk("races/2020-r11-nurburgring.md", circuit_ref="nurburgring")
        assert not Retriever._covers(nurburgring, "constructor_ref", "rb")
        assert not Retriever._covers(nurburgring, "circuit_ref", "nurburg")

    @pytest.mark.asyncio()
    async def test_empty_filters_relax_to_season_before_dropping_all(
        self, retriever: Retriever
    ) -> None:
        retriever.llm.generate.return_value = (
            '{"intent": "factual", "entities": {"drivers": [], "teams": [],'
            ' "circuits": [], "seasons": [2026]},'
            ' "metadata_filter": {"circuit_ref": "bahrain", "season": 2026}}'
        )
        season_rows = [
            {
                "content": f"2026 race {i}",
                "metadata": {"season": 2026},
                "similarity": 0.8,
                "source": f"races/2026-r{i:02d}.md",
            }
            for i in range(6)
        ]
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[]),  # circuit + season: nothing
            MagicMock(data=season_rows),  # season only
        ]

        chunks = await retriever.retrieve("Who won the 2026 Bahrain Grand Prix?")

        filters = [
            c.args[1]["filter_metadata"] for c in retriever.db.rpc.call_args_list
        ]
        assert filters == [{"circuit_ref": "bahrain", "season": 2026}, {"season": 2026}]
        assert [c.source for c in chunks] == [r["source"] for r in season_rows[:5]]

    # A race on the season's schedule with nothing stored yet (it hasn't run,
    # or ran before the refresh): the circuit's earlier races come first.

    @staticmethod
    def _schedule(*circuits: str):
        rounds = tuple(
            RoundSchedule(
                season=2026,
                round=i + 1,
                race_name=f"{c.title()} Grand Prix",
                circuit_ref=c,
                sprint=False,
                sessions=(),
            )
            for i, c in enumerate(circuits)
        )
        return lambda season: rounds if season == 2026 else ()

    @staticmethod
    def _rows(source: str, n: int, **metadata: object) -> list[dict]:
        return [
            {
                "content": f"{source} part {i}",
                "metadata": metadata,
                "similarity": 0.8,
                "source": source,
            }
            for i in range(n)
        ]

    def _ask_about(
        self, retriever: Retriever, circuit: str, season: int = 2026
    ) -> None:
        retriever.llm.generate.return_value = (
            '{"intent": "factual", "entities": {"drivers": [], "teams": [],'
            f' "circuits": [], "seasons": [{season}]}}, "metadata_filter":'
            f' {{"circuit_ref": "{circuit}", "season": {season}}}}}'
        )

    @staticmethod
    def _filters(retriever: Retriever) -> list[dict]:
        return [c.args[1]["filter_metadata"] for c in retriever.db.rpc.call_args_list]

    @pytest.mark.asyncio()
    async def test_a_scheduled_race_with_nothing_stored_relaxes_to_its_circuit(
        self, retriever: Retriever
    ) -> None:
        retriever.schedule = self._schedule("sepang", "losail")
        self._ask_about(retriever, "losail")
        past = self._rows("races/2025-r23-losail.md", 6, circuit_ref="losail")
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[]),  # circuit + season: the race hasn't run
            MagicMock(data=past),  # circuit only
        ]

        chunks = await retriever.retrieve("Who is on pole for the Qatar Grand Prix?")

        assert self._filters(retriever) == [
            {"circuit_ref": "losail", "season": 2026},
            {"circuit_ref": "losail"},
        ]
        assert [c.content for c in chunks] == [r["content"] for r in past[:5]]

    @pytest.mark.asyncio()
    async def test_relaxing_to_the_circuit_drops_only_the_season(
        self, retriever: Retriever
    ) -> None:
        # Without the linker the classifier's own keys stay in the filter
        retriever.schedule = self._schedule("losail")
        retriever.llm.generate.return_value = (
            '{"intent": "factual", "entities": {"drivers": [], "teams": [],'
            ' "circuits": [], "seasons": [2026]}, "metadata_filter":'
            ' {"category": "race", "circuit_ref": "losail", "season": 2026}}'
        )
        past = self._rows("races/2025-r23-losail.md", 6, circuit_ref="losail")
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[]),
            MagicMock(data=past),
        ]

        await retriever.retrieve("Who is on pole for the Qatar Grand Prix?")

        assert self._filters(retriever) == [
            {"category": "race", "circuit_ref": "losail", "season": 2026},
            {"category": "race", "circuit_ref": "losail"},
        ]

    @pytest.mark.asyncio()
    async def test_a_circuit_off_the_schedule_still_relaxes_to_the_season(
        self, retriever: Retriever
    ) -> None:
        # 2026's Bahrain Grand Prix ran at Sepang: no round at Bahrain's circuit
        retriever.schedule = self._schedule("sepang", "losail")
        self._ask_about(retriever, "bahrain")
        season = self._rows("races/2026-r04-sepang.md", 6, season=2026)
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[]),
            MagicMock(data=season),
        ]

        await retriever.retrieve("Who won the 2026 Bahrain Grand Prix?")

        assert self._filters(retriever) == [
            {"circuit_ref": "bahrain", "season": 2026},
            {"season": 2026},
        ]

    @pytest.mark.asyncio()
    async def test_a_scheduled_race_with_a_few_chunks_keeps_the_season_first(
        self, retriever: Retriever
    ) -> None:
        # Some of the race is stored, so the season's races still come next
        retriever.schedule = self._schedule("losail")
        self._ask_about(retriever, "losail")
        stored = self._rows("races/2026-r22-losail.md", 2, season=2026)
        season = self._rows("races/2026-r21-vegas.md", 6, season=2026)
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=stored),
            MagicMock(data=season),
        ]

        await retriever.retrieve("Who won the 2026 Qatar Grand Prix?")

        assert self._filters(retriever) == [
            {"circuit_ref": "losail", "season": 2026},
            {"season": 2026},
        ]

    @pytest.mark.asyncio()
    async def test_a_season_without_a_schedule_file_relaxes_to_the_season(
        self, retriever: Retriever
    ) -> None:
        # Losail is on 2026's schedule, but the question is about 2025's race,
        # and 2025 has no schedule file: the filter's season decides, not this one
        retriever.schedule = self._schedule("losail")
        self._ask_about(retriever, "losail", season=2025)
        season = self._rows("races/2025-r22-vegas.md", 6, season=2025)
        retriever.db.rpc.return_value.execute.side_effect = [
            MagicMock(data=[]),
            MagicMock(data=season),
        ]

        await retriever.retrieve("Who was on pole for the 2025 Qatar Grand Prix?")

        assert self._filters(retriever) == [
            {"circuit_ref": "losail", "season": 2025},
            {"season": 2025},
        ]

    # The production path: a linker, entity searches and coverage together.

    @pytest.mark.asyncio()
    @pytest.mark.parametrize(
        "question",
        [
            "Who won the 2026 Bahrain Grand Prix?",
            "Who won the Bahrain Grand Prix that was held in Malaysia in 2026?",
        ],
    )
    async def test_a_relocated_race_is_found_through_its_season(
        self, retriever: Retriever, question: str
    ) -> None:
        # The circuit's entity search used to fill the candidate list first,
        # so the season-only search never ran
        kb = FakeKnowledgeBase(BAHRAIN_KB)
        retriever.db = kb
        retriever.linker = EntityLinker.from_rows(
            [r["metadata"] for r in BAHRAIN_KB], [], [], BAHRAIN_CIRCUITS
        )
        retriever.llm.generate.return_value = _intent_json(
            {"circuit_ref": "bahrain", "season": 2026},
            circuits=["bahrain"],
            seasons=[2026],
        )

        chunks = await retriever.retrieve(question)

        assert {"season": 2026} in kb.filters
        assert chunks[0].source == "races/2026-r16-sepang.md"
        assert retriever.last_mode == "vector"

    @pytest.mark.asyncio()
    async def test_a_relocated_race_is_found_when_the_classifier_gives_nothing(
        self, retriever: Retriever
    ) -> None:
        # #42: the intent model returned no filter for this question, so the
        # linker reads the circuit and the season from the question itself
        kb = FakeKnowledgeBase(BAHRAIN_KB)
        retriever.db = kb
        retriever.linker = EntityLinker.from_rows(
            [r["metadata"] for r in BAHRAIN_KB], [], [], BAHRAIN_CIRCUITS
        )
        retriever.llm.generate.return_value = _intent_json({})

        chunks = await retriever.retrieve(
            "Who won the Bahrain Grand Prix that was held in Malaysia in 2026?"
        )

        assert kb.filters[0] == {"circuit_ref": "bahrain", "season": 2026}
        assert chunks[0].source == "races/2026-r16-sepang.md"

    def _suzuka(self, retriever: Retriever, filter_: dict) -> FakeKnowledgeBase:
        kb = FakeKnowledgeBase(SUZUKA_KB)
        retriever.db = kb
        retriever.linker = EntityLinker.from_rows(
            [r["metadata"] for r in SUZUKA_KB], [], [], SUZUKA_CIRCUITS
        )
        retriever.llm.generate.return_value = _intent_json(filter_, circuits=["suzuka"])
        return kb

    @pytest.mark.asyncio()
    async def test_a_season_from_the_question_keeps_the_circuit_profile(
        self, retriever: Retriever
    ) -> None:
        # The classifier gave only the circuit; the linker read 2026 from the
        # question, so the race's chunks and other 2026 races filled the list
        kb = self._suzuka(retriever, {"circuit_ref": "suzuka"})

        chunks = await retriever.retrieve(
            "Why is Suzuka hard on tyres for the 2026 cars?"
        )

        assert kb.filters[0] == {"circuit_ref": "suzuka", "season": 2026}
        assert {"circuit_ref": "suzuka", "category": "circuits"} in kb.filters
        assert [c.source for c in chunks] == [
            *["races/2026-r03-suzuka.md"] * 4,
            "circuits/suzuka.md",
        ]

    @pytest.mark.asyncio()
    async def test_a_guessed_season_keeps_the_circuits_page_of_every_running(
        self, retriever: Retriever
    ) -> None:
        # "Suzuka GP" is read as the latest one, but the question may be about them all
        records = _row(
            "records/suzuka.md", 0.4, category="circuit_records", circuit_ref="suzuka"
        )
        kb = self._suzuka(retriever, {"circuit_ref": "suzuka"})
        kb.rows.append(records)

        chunks = await retriever.retrieve("Is pole a must at the Suzuka GP?")

        assert kb.filters[0] == {"circuit_ref": "suzuka", "season": 2026}
        sources = [c.source for c in chunks]
        assert sources[:3] == ["races/2026-r03-suzuka.md"] * 3
        assert set(sources[3:]) == {"records/suzuka.md", "circuits/suzuka.md"}

        # Without embeddings too
        embed = retriever.embedder.embed_query
        embed.side_effect = EmbeddingUnavailable("402")
        chunks = await retriever.retrieve("Is pole a must at the Suzuka GP?")
        assert retriever.last_mode == "fulltext"
        assert "records/suzuka.md" in [c.source for c in chunks]
        embed.side_effect = None

        # A year the question states is no guess
        kb.filters.clear()
        chunks = await retriever.retrieve("Who won the 2026 Suzuka GP?")
        assert "records/suzuka.md" not in [c.source for c in chunks]

    @pytest.mark.asyncio()
    async def test_the_race_asked_about_is_never_crowded_out(
        self, retriever: Retriever
    ) -> None:
        # The circuit's two pages, two drivers and their team make five
        named = [
            _row("records/suzuka.md", 0.4, category="circuit_records"),
            _row("drivers/leclerc.md", 0.3, driver_ref="leclerc"),
            _row("drivers/hamilton.md", 0.3, driver_ref="hamilton"),
            _row("teams/ferrari.md", 0.3, category="team", constructor_ref="ferrari"),
        ]
        named[0]["metadata"]["circuit_ref"] = "suzuka"
        kb = self._suzuka(retriever, {"circuit_ref": "suzuka"})
        kb.rows.extend(named)
        retriever.linker = EntityLinker.from_rows(
            [r["metadata"] for r in kb.rows],
            [
                {"ref": "leclerc", "forename": "Charles", "surname": "Leclerc"},
                {"ref": "hamilton", "forename": "Lewis", "surname": "Hamilton"},
            ],
            [{"ref": "ferrari", "name": "Ferrari"}],
            SUZUKA_CIRCUITS,
        )

        chunks = await retriever.retrieve(
            "How did Leclerc and Hamilton do for Ferrari at the Suzuka GP?"
        )

        sources = [c.source for c in chunks]
        assert len(sources) == 5
        assert "races/2026-r03-suzuka.md" in sources

    @pytest.mark.asyncio()
    @pytest.mark.parametrize("embeddings", [True, False])
    async def test_it_says_which_one_race_a_question_was_about(
        self, retriever: Retriever, embeddings: bool
    ) -> None:
        kb = self._suzuka(retriever, {"circuit_ref": "suzuka"})
        for row in kb.rows:
            if row["metadata"].get("season") == 2026:
                row["metadata"]["round"] = 3
        if not embeddings:
            retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("down")

        await retriever.retrieve("How did Antonelli win the 2026 Suzuka GP?")
        race = retriever.last_race
        assert race is not None
        assert (race.season, race.here, race.latest) == (2026, (3,), False)

        # The race before mustn't stay for a question about none
        await retriever.retrieve("How often does pole win the Suzuka GP?")
        assert retriever.last_race is None

    @pytest.mark.asyncio()
    async def test_a_classifier_season_gets_no_profile_slot(
        self, retriever: Retriever
    ) -> None:
        kb = self._suzuka(retriever, {"circuit_ref": "suzuka", "season": 2026})

        chunks = await retriever.retrieve("Who won at Suzuka in 2026?")

        assert {"circuit_ref": "suzuka", "category": "circuits"} not in kb.filters
        assert "circuits/suzuka.md" not in [c.source for c in chunks]

    @pytest.mark.asyncio()
    async def test_each_team_in_a_comparison_gets_its_own_doc(
        self, retriever: Retriever
    ) -> None:
        retriever.db = FakeKnowledgeBase(TEAMS_KB)
        retriever.linker = EntityLinker.from_rows(*TEAMS_LINKER_ROWS)
        retriever.llm.generate.return_value = _intent_json(
            {}, teams=["Mercedes", "McLaren"]
        )

        chunks = await retriever.retrieve("Compare Mercedes and McLaren this season.")

        sources = [c.source for c in chunks]
        assert "teams/mercedes.md" in sources
        assert "teams/mclaren.md" in sources

    @pytest.mark.asyncio()
    async def test_a_failed_entity_search_keeps_everything_else(
        self, retriever: Retriever
    ) -> None:
        retriever.db = FakeKnowledgeBase(TEAMS_KB, fail_on=[{"driver_ref": "norris"}])
        retriever.linker = EntityLinker.from_rows(*TEAMS_LINKER_ROWS)
        retriever.llm.generate.return_value = _intent_json(
            {}, drivers=["Norris", "Russell"]
        )

        chunks = await retriever.retrieve("Compare Norris and Russell.")

        sources = [c.source for c in chunks]
        assert len(chunks) == 5
        assert "drivers/norris.md" in sources  # found by the main search
        assert "drivers/russell.md" in sources
        assert retriever.last_mode == "vector"

    @pytest.mark.asyncio()
    async def test_a_failed_relaxed_search_moves_on(self, retriever: Retriever) -> None:
        kb = FakeKnowledgeBase(BAHRAIN_KB, fail_on=[{"season": 2026}])
        retriever.db = kb
        retriever.llm.generate.return_value = _intent_json(
            {"circuit_ref": "bahrain", "season": 2026}, circuits=["bahrain"]
        )

        chunks = await retriever.retrieve("Who won the 2026 Bahrain Grand Prix?")

        assert kb.filters[:3] == [
            {"circuit_ref": "bahrain", "season": 2026},
            {"season": 2026},
            {},
        ]
        assert len(chunks) == 5


# A question asked from a race page names no race ("Who won this one?"), so
# the race's own page ranks low. The same round of another season must not
# stand in for it.
RACE_PAGE_KB = [
    _row("explainers/drs-explained.md", 0.90, category="explainer"),
    _row(
        "races/2025-r20-interlagos.md",
        0.85,
        category="race",
        season=2025,
        round=20,
        circuit_ref="interlagos",
    ),
    *(
        _row(
            f"races/2025-r{i:02d}-c{i}.md",
            0.80 - i / 100,
            category="race",
            season=2025,
            round=i,
            circuit_ref=f"c{i}",
        )
        for i in range(1, 8)
    ),
    _row(
        "races/2026-r20-interlagos.md",
        0.40,
        category="race",
        season=2026,
        round=20,
        circuit_ref="interlagos",
    ),
]
BRAZIL_2026 = RaceRef(season=2026, round=20)
BRAZIL_2026_FILTER = {"category": "race", "season": 2026, "round": 20}


class TestRacePageQuestions:
    @pytest.fixture()
    def retriever(self) -> Retriever:
        llm = AsyncMock()
        llm.generate.return_value = _intent_json({})
        embedder = MagicMock()
        embedder.embed_query.return_value = [0.1] * 768
        return Retriever(db=FakeKnowledgeBase(RACE_PAGE_KB), llm=llm, embedder=embedder)

    @pytest.mark.asyncio()
    async def test_a_race_page_question_gets_its_race_page(
        self, retriever: Retriever
    ) -> None:
        chunks = await retriever.retrieve("Who won this one?", race=BRAZIL_2026)

        sources = [c.source for c in chunks]
        assert len(chunks) == 5
        assert "races/2026-r20-interlagos.md" in sources
        # the question as typed is searched first, with no race filter
        assert retriever.db.filters[0] == {}
        assert BRAZIL_2026_FILTER in retriever.db.filters
        assert retriever.last_mode == "vector"

    @pytest.mark.asyncio()
    async def test_the_race_slot_never_pushes_out_the_best_match(
        self, retriever: Retriever
    ) -> None:
        chunks = await retriever.retrieve("What does DRS do?", race=BRAZIL_2026)

        assert chunks[0].source == "explainers/drs-explained.md"
        assert "races/2026-r20-interlagos.md" in [c.source for c in chunks]

    @pytest.mark.asyncio()
    async def test_a_race_that_ranks_on_its_own_is_not_repeated(
        self, retriever: Retriever
    ) -> None:
        retriever.db = FakeKnowledgeBase(
            [
                {**r, "similarity": 0.95} if r["metadata"].get("season") == 2026 else r
                for r in RACE_PAGE_KB
            ]
        )

        chunks = await retriever.retrieve("Who won this one?", race=BRAZIL_2026)

        sources = [c.source for c in chunks]
        assert sources.count("races/2026-r20-interlagos.md") == 1
        assert sources[0] == "races/2026-r20-interlagos.md"
        assert len(chunks) == 5

    @pytest.mark.asyncio()
    async def test_a_failed_race_search_keeps_everything_else(
        self, retriever: Retriever
    ) -> None:
        retriever.db = FakeKnowledgeBase(RACE_PAGE_KB, fail_on=[BRAZIL_2026_FILTER])

        chunks = await retriever.retrieve("Who won this one?", race=BRAZIL_2026)

        assert len(chunks) == 5
        assert retriever.last_mode == "vector"

    @pytest.mark.asyncio()
    async def test_the_race_slot_holds_without_embeddings(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")

        chunks = await retriever.retrieve("Who won this one?", race=BRAZIL_2026)

        assert "races/2026-r20-interlagos.md" in [c.source for c in chunks]
        assert len(chunks) == 5
        assert retriever.last_mode == "fulltext"

    @staticmethod
    def _lexical_kb(fail_table: bool = False) -> LexicalKnowledgeBase:
        # The race's page shares no word with "Who triumphed?"; the explainer does
        return LexicalKnowledgeBase(
            [
                {
                    **_row("explainers/podium.md", 0.0, category="explainer"),
                    "content": "Who triumphed: the podium explained",
                },
                {
                    **_row(
                        "races/2026-r20-interlagos.md",
                        0.0,
                        category="race",
                        season=2026,
                        round=20,
                        circuit_ref="interlagos",
                    ),
                    "content": "Winner: Lando Norris",
                },
            ],
            fail_table=fail_table,
        )

    @pytest.mark.asyncio()
    async def test_without_embeddings_the_race_page_comes_with_no_shared_word(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.db = self._lexical_kb()

        chunks = await retriever.retrieve("Who triumphed?", race=BRAZIL_2026)

        assert [c.source for c in chunks] == [
            "explainers/podium.md",
            "races/2026-r20-interlagos.md",
        ]
        # full text found nothing in the race, so its page was read directly
        assert retriever.db.table_reads == [BRAZIL_2026_FILTER]
        assert retriever.last_mode == "fulltext"

    @pytest.mark.asyncio()
    async def test_without_embeddings_a_race_found_by_full_text_needs_no_read(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.db = self._lexical_kb()

        chunks = await retriever.retrieve("Who was the winner?", race=BRAZIL_2026)

        assert "races/2026-r20-interlagos.md" in [c.source for c in chunks]
        assert retriever.db.table_reads == []

    @pytest.mark.asyncio()
    async def test_a_failed_race_page_read_keeps_the_full_text_answer(
        self, retriever: Retriever
    ) -> None:
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")
        retriever.db = self._lexical_kb(fail_table=True)

        chunks = await retriever.retrieve("Who triumphed?", race=BRAZIL_2026)

        assert [c.source for c in chunks] == ["explainers/podium.md"]
        assert retriever.last_mode == "fulltext"

    @pytest.mark.asyncio()
    @pytest.mark.parametrize(
        "question", ["Who won this one?", "Compare Norris and Russell."]
    )
    async def test_without_a_race_the_searches_are_unchanged(
        self, retriever: Retriever, question: str
    ) -> None:
        # The searches main ran before the race field existed, pinned
        retriever.db = FakeKnowledgeBase(TEAMS_KB)
        retriever.linker = EntityLinker.from_rows(*TEAMS_LINKER_ROWS)
        drivers = ["Norris", "Russell"] if "Compare" in question else []
        retriever.llm.generate.return_value = _intent_json({}, drivers=drivers)

        chunks = await retriever.retrieve(question)

        expected = (
            [{}, {"driver_ref": "norris"}, {"driver_ref": "russell"}]
            if drivers
            else [{}]
        )
        assert retriever.db.filters == expected
        assert len(chunks) == 5

    def test_a_race_ref_is_whole_numbers_in_range(self) -> None:
        with pytest.raises(ValueError):
            RaceRef(season=2026, round=0)
        with pytest.raises(ValueError):
            RaceRef(season="2026", round=20)
        with pytest.raises(ValueError):
            RaceRef(season=2026, round=20, name="Brazil")


# A season's page and a race named without a year. Live on Dec 11,
# the 2023 Abu Dhabi race outscored 2025's and 2026's on the words, and "How did
# Antonelli win the 2026 title?" got no page telling how.


def _doc(source: str, n: int, top: float, **metadata: object) -> list[dict]:
    """``n`` chunks of one doc, the first scoring ``top``."""
    return [
        {
            "content": f"{source} part {i}",
            "metadata": metadata,
            "similarity": top - i / 100,
            "source": source,
        }
        for i in range(n)
    ]


def _yas_marina(season: int, rnd: int, n: int, top: float) -> list[dict]:
    return _doc(
        f"races/{season}-r{rnd}-yas_marina.md",
        n,
        top,
        category="race",
        season=season,
        round=rnd,
        circuit_ref="yas_marina",
    )


SEASONS_KB = [
    *_doc(
        "drivers/antonelli.md",
        5,
        0.90,
        category="driver",
        driver_ref="antonelli",
        constructor_ref="mercedes",
    ),
    *_doc("seasons/2026-season.md", 3, 0.60, category="season", season=2026),
    *_yas_marina(2023, 22, 5, 0.85),
    *_yas_marina(2025, 24, 4, 0.75),
    *_yas_marina(2026, 23, 5, 0.70),
]


class TestSeasonsAndYears:
    @pytest.fixture()
    def retriever(self) -> Retriever:
        embedder = MagicMock()
        embedder.embed_query.return_value = [0.1] * 768
        return Retriever(
            db=MagicMock(), llm=AsyncMock(), embedder=embedder, rerank_enabled=False
        )

    @staticmethod
    def _use(
        retriever: Retriever, rows: list[dict], filter_: dict, **entities: list
    ) -> FakeKnowledgeBase:
        kb = FakeKnowledgeBase(rows)
        retriever.db = kb
        retriever.linker = EntityLinker.from_rows(
            [r["metadata"] for r in rows],
            [{"ref": "antonelli", "forename": "Andrea Kimi", "surname": "Antonelli"}],
            [],
            [
                {
                    "ref": "yas_marina",
                    "name": "Yas Marina Circuit",
                    "location": "Abu Dhabi",
                    "country": "UAE",
                }
            ],
        )
        retriever.linker.today = lambda: date(2026, 12, 11)
        retriever.llm.generate.return_value = _intent_json(filter_, **entities)
        return kb

    @pytest.mark.asyncio()
    async def test_a_title_question_gets_its_seasons_page(
        self, retriever: Retriever
    ) -> None:
        kb = self._use(
            retriever, SEASONS_KB, {"driver_ref": "antonelli"}, drivers=["antonelli"]
        )

        chunks = await retriever.retrieve("How did Antonelli win the 2026 title?")

        # Two pieces of it: who won is in one, how and who led when in the others
        assert {"category": "season", "season": 2026} in kb.filters
        assert [c.source for c in chunks] == [
            *["drivers/antonelli.md"] * 3,
            *["seasons/2026-season.md"] * 2,
        ]

    @pytest.mark.asyncio()
    async def test_the_seasons_page_keeps_its_slot_without_embeddings(
        self, retriever: Retriever
    ) -> None:
        kb = self._use(
            retriever, SEASONS_KB, {"driver_ref": "antonelli"}, drivers=["antonelli"]
        )
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")

        chunks = await retriever.retrieve("How did Antonelli win the 2026 title?")

        assert retriever.last_mode == "fulltext"
        assert {"category": "season", "season": 2026} in kb.filters
        assert [c.source for c in chunks] == [
            *["drivers/antonelli.md"] * 3,
            *["seasons/2026-season.md"] * 2,
        ]

    @pytest.mark.asyncio()
    async def test_without_embeddings_the_seasons_page_comes_with_no_shared_word(
        self, retriever: Retriever
    ) -> None:
        driver = {"category": "driver", "driver_ref": "antonelli"}
        rows = [
            *(
                {
                    **_row("drivers/antonelli.md", 0.0, **driver),
                    "content": f"Antonelli {i}",
                }
                for i in range(5)
            ),
            {
                **_row("seasons/2026-season.md", 0.0, category="season", season=2026),
                "content": "Points after every round",
            },
        ]
        self._use(retriever, rows, {"driver_ref": "antonelli"}, drivers=["antonelli"])
        kb = LexicalKnowledgeBase(rows)
        retriever.db = kb
        retriever.embedder.embed_query.side_effect = EmbeddingUnavailable("402")

        chunks = await retriever.retrieve("How did Antonelli win the 2026 title?")

        assert [c.source for c in chunks] == [
            *["drivers/antonelli.md"] * 4,
            "seasons/2026-season.md",
        ]
        # full text found no word of the question in it, so it was read directly
        assert kb.table_reads == [{"category": "season", "season": 2026}]

        # Two pieces of it when it has them, found by a word of the question or not
        for second in ("Final table", "The final table"):
            rows[6:] = [{**rows[5], "content": second}]
            chunks = await retriever.retrieve("How did Antonelli win the 2026 title?")
            pieces = {c.content for c in chunks if c.source.startswith("seasons/")}
            assert pieces == {"Points after every round", second}

    @pytest.mark.asyncio()
    async def test_a_seasons_page_that_ranks_on_its_own_is_not_repeated(
        self, retriever: Retriever
    ) -> None:
        rows = [
            *_doc("seasons/2026-season.md", 3, 0.95, category="season", season=2026),
            *SEASONS_KB[5:],
        ]
        self._use(retriever, rows, {})

        chunks = await retriever.retrieve("Who won the 2026 title?")

        assert [c.source for c in chunks][:3] == ["seasons/2026-season.md"] * 3
        assert [c.source for c in chunks].count("seasons/2026-season.md") == 3

    @pytest.mark.asyncio()
    async def test_only_the_linker_names_a_seasons_page(
        self, retriever: Retriever
    ) -> None:
        kb = FakeKnowledgeBase(SEASONS_KB)
        retriever.db = kb
        retriever.llm.generate.return_value = json.dumps(
            {
                **json.loads(_intent_json({"driver_ref": "antonelli"})),
                "season_page": 2026,
                "latest_race": True,
            }
        )

        await retriever.retrieve("How did Antonelli win the 2026 title?")

        assert {"category": "season", "season": 2026} not in kb.filters

    @pytest.mark.asyncio()
    async def test_a_race_named_without_a_year_gets_its_latest_running(
        self, retriever: Retriever
    ) -> None:
        kb = self._use(
            retriever,
            SEASONS_KB,
            {"circuit_ref": "yas_marina"},
            circuits=["yas_marina"],
        )

        chunks = await retriever.retrieve(
            "How did Verstappen win the Abu Dhabi Grand Prix from fourth?"
        )

        assert kb.filters[0] == {"circuit_ref": "yas_marina", "season": 2026}
        assert [c.source for c in chunks] == ["races/2026-r23-yas_marina.md"] * 5

    @pytest.mark.asyncio()
    async def test_a_latest_race_with_few_chunks_is_topped_up_from_its_circuit(
        self, retriever: Retriever
    ) -> None:
        # Its circuit's other races before the season's other races
        rows = [
            *_yas_marina(2023, 22, 5, 0.85),
            *_yas_marina(2026, 23, 2, 0.70),
            *_doc(
                "races/2026-r22-losail.md",
                5,
                0.80,
                category="race",
                season=2026,
                round=22,
                circuit_ref="losail",
            ),
        ]
        kb = self._use(
            retriever, rows, {"circuit_ref": "yas_marina"}, circuits=["yas_marina"]
        )

        chunks = await retriever.retrieve("Who won the Abu Dhabi Grand Prix?")

        assert kb.filters[:2] == [
            {"circuit_ref": "yas_marina", "season": 2026},
            {"circuit_ref": "yas_marina"},
        ]
        assert [c.source for c in chunks] == [
            *["races/2026-r23-yas_marina.md"] * 2,
            *["races/2023-r22-yas_marina.md"] * 3,
        ]

    @pytest.mark.asyncio()
    async def test_last_year_gets_last_years_race(self, retriever: Retriever) -> None:
        kb = self._use(
            retriever,
            SEASONS_KB,
            {"circuit_ref": "yas_marina", "season": 2023},
            circuits=["yas_marina"],
        )

        chunks = await retriever.retrieve("What happened in Abu Dhabi last year?")

        assert kb.filters[0] == {"circuit_ref": "yas_marina", "season": 2025}
        assert [c.source for c in chunks][:4] == ["races/2025-r24-yas_marina.md"] * 4
