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
    """Asks ``first``, and ``backup`` when ``first`` fails, or ends, without a word."""

    def __init__(self, first: LLMProvider, backup: LLMProvider) -> None:
        self.first = first
        self.backup = backup
        self.model = first.model

    def _turn_to_backup(self, why: LLMError | None) -> None:
        logger.warning(
            "%s failed (%s), asking the backup %s",
            self.first.model,
            (why.status_code or "no status") if why else "no words",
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
        # None when it ended without a word: a reasoning model can spend it all thinking
        first_failure: LLMError | None = None
        try:
            if said := await self.first.generate(messages, **options):
                return said
        except LLMError as exc:
            first_failure = exc
        self._turn_to_backup(first_failure)
        why: LLMError | None = None
        try:
            if said := await self.backup.generate(messages, **options):
                return said
        except LLMError as exc:
            why = exc
        self._both_failed(why)
        if first_failure:
            raise first_failure from why
        return ""

    async def stream_chat(
        self,
        messages: list[Message],
        *,
        temperature: float = 0.7,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        options = {"temperature": temperature, "max_tokens": max_tokens}
        begun = False
        first_failure: LLMError | None = None
        try:
            async for token in self.first.stream_chat(messages, **options):
                begun = True
                yield token
            if begun:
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
        why: LLMError | None = None
        try:
            async for token in self.backup.stream_chat(messages, **options):
                begun = True
                yield token
        except LLMError as exc:
            if begun:
                raise
            why = exc
        if not begun:
            # Failed, or all thought and no words, or its words came in a field of
            # their own. With no reason from the first one either, the chat hears
            # nothing and says so, as it does without a backup
            self._both_failed(why)
            if first_failure:
                raise first_failure from why

    async def health_check(self) -> None:
        """The first model's own health: a backup must not hide that it's gone."""
        await self.first.health_check()
