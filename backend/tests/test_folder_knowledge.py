"""The quality check's in-memory search over a folder of pages
(scripts/folder_knowledge.py): the same answers the database's search gives."""

import asyncio
import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.db.supabase import fetch_all
from app.rag.retriever import Retriever

_SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
_spec = importlib.util.spec_from_file_location(
    "folder_knowledge", _SCRIPTS / "folder_knowledge.py"
)
fk = importlib.util.module_from_spec(_spec)
sys.modules["folder_knowledge"] = fk
_spec.loader.exec_module(fk)


class Embedder:
    """Points a page or question at the axis of the first word below it holds."""

    WORDS = ("monza", "title", "tyres")

    def _vector(self, text: str) -> list[float]:
        at = next((n for n, w in enumerate(self.WORDS) if w in text.lower()), None)
        # Longer than one, so the search has to scale it
        return [3.0 if n == at else 0.1 for n in range(len(self.WORDS))]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(t) for t in texts]

    def embed_query(self, query: str) -> list[float]:
        return self._vector(query)


class LiveDatabase:
    """Answers with who it is, and notes what it was asked."""

    def __init__(self) -> None:
        self.asked: list[str] = []

    def table(self, name: str) -> SimpleNamespace:
        self.asked.append(name)
        return SimpleNamespace(name=name)

    def rpc(self, name: str, _params: dict) -> SimpleNamespace:
        self.asked.append(name)
        return SimpleNamespace(execute=lambda: SimpleNamespace(data=[]))


def _page(folder: Path, name: str, front: str, text: str) -> None:
    path = folder / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f"---\n{front}\n---\n\n# {name}\n\n{text * 30}\n")


@pytest.fixture
def folder(tmp_path: Path) -> Path:
    root = tmp_path / "knowledge"
    _page(
        root,
        "races/2026-r13-monza.md",
        "category: race\nseason: 2026\ncircuit_ref: monza",
        "Antonelli won at Monza from the back of the grid. ",
    )
    _page(
        root,
        "seasons/2021-season.md",
        "category: season\nseason: 2021\ndriver_refs:\n  - hamilton\n"
        "  - max_verstappen",
        "Verstappen won the title in the last race of the year. ",
    )
    return root


def test_the_nearest_page_comes_first_with_its_similarity(folder: Path) -> None:
    db = fk.FolderKnowledge(LiveDatabase(), folder, Embedder())
    retriever = Retriever(db=db, llm=None, embedder=Embedder())

    chunks = asyncio.run(retriever.vector_search("Who won the title?", {}, top_k=2))

    assert [c.source for c in chunks] == [
        "seasons/2021-season.md",
        "races/2026-r13-monza.md",
    ]
    assert chunks[0].similarity == pytest.approx(1.0)
    assert chunks[1].similarity < 0.2


def test_a_filter_keeps_only_the_pages_that_hold_it(folder: Path) -> None:
    db = fk.FolderKnowledge(LiveDatabase(), folder, Embedder())
    retriever = Retriever(db=db, llm=None, embedder=Embedder())

    async def found(wanted: dict) -> list[str]:
        chunks = await retriever.vector_search("Who won the title?", wanted)
        return [c.source for c in chunks]

    assert asyncio.run(found({"season": 2026})) == ["races/2026-r13-monza.md"]
    assert asyncio.run(found({"driver_refs": ["hamilton"]})) == [
        "seasons/2021-season.md"
    ]
    assert asyncio.run(found({"season": 2019})) == []


def test_the_linkers_and_the_slots_reads_come_from_the_folder(folder: Path) -> None:
    live = LiveDatabase()
    db = fk.FolderKnowledge(live, folder, Embedder())

    rows = fetch_all(
        lambda: db.table("knowledge_chunks").select("id, metadata").order("id")
    )
    page = (
        db.table("knowledge_chunks")
        .select("content, metadata, source")
        .contains("metadata", {"category": "season", "season": 2021})
        .order("id")
        .limit(1)
        .execute()
        .data
    )

    assert {r["metadata"]["season"] for r in rows} == {2026, 2021}
    assert [r["source"] for r in page] == ["seasons/2021-season.md"]
    assert live.asked == []


def test_the_other_tables_are_still_the_databases(folder: Path) -> None:
    live = LiveDatabase()
    db = fk.FolderKnowledge(live, folder, Embedder())

    db.table("drivers")

    assert live.asked == ["drivers"]


# The word search would score the live pages, and the spend guard counts by writing
@pytest.mark.parametrize("name", ["search_knowledge_text", "consume_api_budget"])
def test_none_of_the_databases_functions_run(folder: Path, name: str) -> None:
    live = LiveDatabase()
    db = fk.FolderKnowledge(live, folder, Embedder())

    with pytest.raises(NotImplementedError, match=name):
        db.rpc(name, {})
    assert live.asked == []


def test_it_can_only_read(folder: Path) -> None:
    pages = fk.FolderKnowledge(LiveDatabase(), folder, Embedder()).table(
        "knowledge_chunks"
    )
    for write in ("insert", "upsert", "update", "delete"):
        assert not hasattr(pages, write)


def test_an_empty_folder_is_refused(tmp_path: Path) -> None:
    with pytest.raises(ValueError, match="no knowledge pages"):
        fk.FolderKnowledge(LiveDatabase(), tmp_path, Embedder())


@pytest.mark.parametrize(
    ("value", "wanted", "holds"),
    [
        ({"a": 1, "b": 2}, {}, True),
        ({"a": 1}, {"a": 1, "b": 2}, False),
        ({"a": ["x", "y"]}, {"a": ["y"]}, True),
        ({"a": ["x"]}, {"a": ["x", "y"]}, False),
        ({"a": ["x"]}, {"a": []}, True),
        ({"a": "x"}, {"a": ["x"]}, False),
        ({"a": 2026}, {"a": "2026"}, False),
        ({"a": True}, {"a": 1}, False),
        (None, {"a": 1}, False),
    ],
)
def test_contains_reads_as_the_databases_operator(
    value: object, wanted: dict, holds: bool
) -> None:
    assert fk.contains(value, wanted) is holds
