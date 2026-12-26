"""A second model for when the first can't answer.

Groq's free tier gives the answer model 8K tokens a minute and 200K a day, about 40
answers, so a busy minute or a busy day used to end in "try again". With a backup set,
that question goes to the second service in the same request.
"""

import logging
from collections.abc import AsyncIterator

import httpx

from app.llm.base import LLMError, LLMProvider, Message

logger = logging.getLogger(__name__)


class WithBackup(LLMProvider):
    """Asks ``first``, and ``backup`` when ``first`` fails before its first word."""

    def __init__(self, first: LLMProvider, backup: LLMProvider) -> None:
        self.first = first
        self.backup = backup
        self.model = first.model

    def _turn_to_backup(self, exc: LLMError) -> None:
        logger.warning(
            "%s failed (%s), asking the backup %s",
            self.first.model,
            exc.status_code or "no status",
            self.backup.model,
        )

    def _both_failed(self, why: LLMError | None) -> None:
        """The reader hears the first one's reason, the one that says when to come back,
        so what was wrong with the backup is only here."""
        logger.warning(
            "The backup %s failed too (%s)",
            self.backup.model,
            (why.status_code or "no status") if why else "no words",
        )

    async def generate(
        self,
        messages: list[Message],
        *,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        json_mode: bool = False,
    ) -> str:
        options = {
            "temperature": temperature,
            "max_tokens": max_tokens,
            "json_mode": json_mode,
        }
        try:
            return await self.first.generate(messages, **options)
        except LLMError as exc:
            self._turn_to_backup(exc)
            first_failure = exc
        try:
            said = await self.backup.generate(messages, **options)
        except LLMError as exc:
            self._both_failed(exc)
            raise first_failure from exc
        if not said:
            self._both_failed(None)
            raise first_failure
        return said

    async def stream_chat(
        self,
        messages: list[Message],
        *,
        temperature: float = 0.7,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        options = {"temperature": temperature, "max_tokens": max_tokens}
        begun = False
        try:
            async for token in self.first.stream_chat(messages, **options):
                begun = True
                yield token
            return
        except LLMError as exc:
            if begun:
                # Half an answer can't be carried on by another model
                raise
            first_failure = exc
        except httpx.HTTPError as exc:
            # Groq's SDK wraps a request that fails, not a stream that stalls or drops
            if begun:
                raise
            first_failure = LLMError("The first model stopped before its first word")
            first_failure.__cause__ = exc
        self._turn_to_backup(first_failure)
        try:
            async for token in self.backup.stream_chat(messages, **options):
                begun = True
                yield token
        except LLMError as exc:
            if begun:
                raise
            self._both_failed(exc)
            raise first_failure from exc
        if not begun:
            # All thought and no words, or its words came in a field of their own
            self._both_failed(None)
            raise first_failure

    async def health_check(self) -> None:
        """The first model's own health: a backup must not hide that it's gone."""
        await self.first.health_check()
