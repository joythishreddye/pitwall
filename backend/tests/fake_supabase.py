"""A stand-in for the Supabase client that runs PostgREST-style reads on dict
rows: select (columns ignored), eq, gte, lte, in_, order, limit and range.

Rows come back whole, so a nested select like ``constructors(ref)`` works when
the row carries a ``constructors`` dict. Counts each query run, for the cache
tests.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from typing import Any


class FakeQuery:
    def __init__(self, db: FakeSupabase, table: str, rows: list[dict]) -> None:
        self._db, self._table, self._rows = db, table, rows

    def _where(self, keep: Callable[[dict], bool]) -> FakeQuery:
        return FakeQuery(self._db, self._table, [r for r in self._rows if keep(r)])

    def select(self, *_args: object, **_kwargs: object) -> FakeQuery:
        return self

    def eq(self, column: str, value: object) -> FakeQuery:
        return self._where(lambda r: r.get(column) == value)

    def gte(self, column: str, value: Any) -> FakeQuery:
        return self._where(lambda r: r.get(column) is not None and r[column] >= value)

    def lte(self, column: str, value: Any) -> FakeQuery:
        return self._where(lambda r: r.get(column) is not None and r[column] <= value)

    def in_(self, column: str, values: list) -> FakeQuery:
        wanted = set(values)
        return self._where(lambda r: r.get(column) in wanted)

    def order(self, column: str, desc: bool = False) -> FakeQuery:
        rows = sorted(self._rows, key=lambda r: r[column], reverse=desc)
        return FakeQuery(self._db, self._table, rows)

    def limit(self, count: int) -> FakeQuery:
        return FakeQuery(self._db, self._table, self._rows[:count])

    def range(self, start: int, end: int) -> FakeQuery:
        return FakeQuery(self._db, self._table, self._rows[start : end + 1])

    def execute(self) -> Any:
        self._db.queries.append(self._table)
        return type("Response", (), {"data": [dict(r) for r in self._rows]})()


class FakeSupabase:
    def __init__(self, tables: Mapping[str, list[dict]]) -> None:
        self.tables = {name: list(rows) for name, rows in tables.items()}
        self.queries: list[str] = []  # the table of each query run

    def table(self, name: str) -> FakeQuery:
        return FakeQuery(self, name, self.tables.get(name, []))
