"""Search a folder of knowledge pages in memory, the way the database would.

For eval_rag.py --knowledge: it answers the retriever's vector search and its reads of
knowledge_chunks from the pages in a folder, cut and embedded as an ingest does it, so
new pages can be scored before anything is written. The database's full-text search
can't see a folder, so it's refused rather than answered from the live pages.
Everything else (drivers, teams, circuits) still reads the database.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Protocol

import numpy as np

from app.rag.chunker import chunk_markdown

_TABLE = "knowledge_chunks"
_SEARCH = "match_knowledge_chunks"
_WORD_SEARCH = "search_knowledge_text"


class EmbedsDocuments(Protocol):
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...


def contains(value: Any, wanted: Any) -> bool:
    """Postgres's jsonb ``value @> wanted``, for the filters the retriever builds."""
    if isinstance(wanted, dict):
        return isinstance(value, dict) and all(
            k in value and contains(value[k], v) for k, v in wanted.items()
        )
    if isinstance(wanted, list):
        return isinstance(value, list) and all(
            any(contains(v, w) for v in value) for w in wanted
        )
    if isinstance(value, bool) or isinstance(wanted, bool):
        return value is wanted  # True isn't 1 in JSON
    return value == wanted


class _Call:
    """One request, run when it's executed, as the client's are."""

    def __init__(self, run: Callable[[], list[dict]]) -> None:
        self._run = run

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=self._run())


class _Rows:
    """The reads the retriever and the linker make of knowledge_chunks. A read it
    doesn't know fails loudly instead of answering from the database."""

    def __init__(self, rows: list[dict]) -> None:
        self._rows = rows

    def select(self, _columns: str) -> _Rows:
        return self

    def contains(self, column: str, wanted: dict) -> _Rows:
        return _Rows([r for r in self._rows if contains(r[column], wanted)])

    def order(self, column: str) -> _Rows:
        return _Rows(sorted(self._rows, key=lambda r: r[column]))

    def range(self, start: int, end: int) -> _Rows:
        return _Rows(self._rows[start : end + 1])

    def limit(self, count: int) -> _Rows:
        return _Rows(self._rows[:count])

    def execute(self) -> SimpleNamespace:
        return SimpleNamespace(data=self._rows)


class FolderKnowledge:
    """The database client, with its knowledge pages read from a folder instead."""

    def __init__(self, db: Any, folder: Path, embedder: EmbedsDocuments) -> None:
        self._db = db
        chunks = [c for p in sorted(folder.rglob("*.md")) for c in chunk_markdown(p)]
        if not chunks:
            raise ValueError(f"no knowledge pages in {folder}")
        self.rows = [{"id": n, **chunk} for n, chunk in enumerate(chunks, start=1)]
        vectors = np.asarray(embedder.embed_documents([c["content"] for c in chunks]))
        self._units = vectors / np.linalg.norm(vectors, axis=1, keepdims=True)

    def table(self, name: str) -> Any:
        return _Rows(self.rows) if name == _TABLE else self._db.table(name)

    def rpc(self, name: str, params: dict) -> Any:
        if name == _WORD_SEARCH:
            raise NotImplementedError("a folder has no full-text search")
        if name != _SEARCH:
            return self._db.rpc(name, params)
        return _Call(
            lambda: self._nearest(
                params["query_embedding"],
                params["filter_metadata"],
                params["match_count"],
            )
        )

    def _nearest(self, query: list[float], wanted: dict, count: int) -> list[dict]:
        vector = np.asarray(query)
        similarity = self._units @ (vector / np.linalg.norm(vector))
        kept = [n for n, r in enumerate(self.rows) if contains(r["metadata"], wanted)]
        kept.sort(key=lambda n: -similarity[n])
        return [
            {**self.rows[n], "similarity": float(similarity[n])} for n in kept[:count]
        ]
