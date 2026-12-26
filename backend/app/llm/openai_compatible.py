"""Any service that speaks OpenAI's chat completions, over plain HTTP.

Used for the backup model: Cloudflare Workers AI gives an account 10,000 neurons a day
free, about 40 of the chat's answers from the same gpt-oss-120b, and on its free plan
answers with an error, never a bill, past them (read in its docs 2026-12-25).
"""

import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.llm.base import LLMError, LLMProvider, Message

logger = logging.getLogger(__name__)

# Seconds to connect, and between two parts of an answer
_TIMEOUT = httpx.Timeout(30.0, connect=5.0)


def _retry_after(response: httpx.Response) -> float | None:
    header = response.headers.get("retry-after", "")
    return float(header) if header.isdigit() else None


class OpenAICompatibleProvider(LLMProvider):
    """A chat completions endpoint, such as Cloudflare Workers AI's.

    A reasoning model's thinking comes in a field of its own; only the answer is read.
    """

    def __init__(
        self,
        base_url: str,
        model: str,
        api_key: str,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.model = model
        self.client = client or httpx.AsyncClient(timeout=_TIMEOUT)
        self._url = f"{base_url.rstrip('/')}/chat/completions"
        self._headers = {"Authorization": f"Bearer {api_key}"}

    def _request(
        self, messages: list[Message], temperature: float, max_tokens: int
    ) -> dict[str, Any]:
        return {
            "model": self.model,
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

    # No reasoning effort is sent: Cloudflare's page for gpt-oss-120b names no parameter
    # for it, so the model thinks at its default, medium, against Groq's low here.

    def _refused(self, response: httpx.Response) -> LLMError:
        # Its own words stay out of the error: they can hold the account's address
        return LLMError(
            f"The backup model returned {response.status_code}",
            status_code=response.status_code,
            retry_after=_retry_after(response),
        )

    async def generate(
        self,
        messages: list[Message],
        *,
        temperature: float = 0.7,
        max_tokens: int = 1024,
        json_mode: bool = False,
    ) -> str:
        request = self._request(messages, temperature, max_tokens)
        try:
            response = await self.client.post(
                self._url, json=request, headers=self._headers
            )
        except httpx.HTTPError as exc:
            raise LLMError("Could not reach the backup model") from exc
        if not response.is_success:
            raise self._refused(response)
        try:
            said = response.json()["choices"][0]["message"]["content"] or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMError("The backup model's answer can't be read") from exc
        # JSON mode isn't asked for: Cloudflare's list of models that have it leaves out
        # gpt-oss. The prompt already asks for JSON alone, so only a fence comes off.
        return _unfenced(said) if json_mode else said

    async def stream_chat(
        self,
        messages: list[Message],
        *,
        temperature: float = 0.7,
        max_tokens: int = 1024,
    ) -> AsyncIterator[str]:
        request = self._request(messages, temperature, max_tokens) | {"stream": True}
        streamed = ended = False
        try:
            async with self.client.stream(
                "POST", self._url, json=request, headers=self._headers
            ) as response:
                if not response.is_success:
                    raise self._refused(response)
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    streamed = True
                    data = line.removeprefix("data:").strip()
                    if data == "[DONE]":
                        return
                    token, last = _read(data)
                    ended = ended or last
                    if token:
                        yield token
        except httpx.HTTPError as exc:
            raise LLMError("The backup model stopped answering") from exc
        if not streamed:
            raise LLMError("The backup model's answer wasn't a stream")
        if not ended:
            # The connection closed as if all was well, with the answer half said
            raise LLMError("The backup model stopped part way")

    async def health_check(self) -> None:
        """One word from the model: these services share no way to look one up."""
        await self.generate([Message("user", "Say ok.")], max_tokens=16)


def _unfenced(said: str) -> str:
    """The JSON in a reply, without the code fence a model may put around it."""
    said = said.strip()
    if not said.startswith("```"):
        return said
    return said.partition("\n")[2].rpartition("```")[0].strip()


def _read(data: str) -> tuple[str, bool]:
    """The answer's next words in one line of the stream ("" when it has none), and
    whether they're the last."""
    try:
        event = json.loads(data)
        if event.get("error"):
            raise LLMError("The backup model failed part way")
        choices = event.get("choices") or []
        if not choices:
            return "", False
        said = (choices[0].get("delta") or {}).get("content") or ""
        return said, bool(choices[0].get("finish_reason"))
    except (ValueError, AttributeError, IndexError, TypeError) as exc:
        raise LLMError("The backup model's answer can't be read") from exc
