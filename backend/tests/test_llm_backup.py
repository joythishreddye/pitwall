"""The backup model: when it's asked, what it's asked, and what a reader hears if both
fail."""

import json
from collections.abc import Callable

import httpx
import pytest
from pydantic import ValidationError

from app.config import Settings
from app.llm.backup import WithBackup
from app.llm.base import LLMError, LLMProvider, Message
from app.llm.factory import create_llm
from app.llm.groq import GroqProvider
from app.llm.openai_compatible import OpenAICompatibleProvider

ASK = [Message("system", "You are PitWall"), Message("user", "Who won?")]
BUSY = LLMError("Groq returned 429", status_code=429, retry_after=40.0)
SET = {
    "llm_backup_base_url": "https://ai.example/v1",
    "llm_backup_api_key": "k",
    "llm_backup_model": "big",
    "llm_backup_intent_model": "small",
}


class _Fake(LLMProvider):
    def __init__(self, model: str, says: list[str | LLMError]) -> None:
        self.model = model
        self.says = says
        self.asked = 0

    async def generate(self, messages, **_options) -> str:
        self.asked += 1
        for part in self.says:
            if isinstance(part, LLMError):
                raise part
        return "".join(self.says)

    async def stream_chat(self, messages, **_options):
        self.asked += 1
        for part in self.says:
            if isinstance(part, LLMError):
                raise part
            yield part

    async def health_check(self) -> None:
        await self.generate([])


async def _heard(llm: LLMProvider) -> list[str]:
    return [token async for token in llm.stream_chat(ASK)]


async def test_the_backup_stays_quiet_while_the_first_answers() -> None:
    backup = _Fake("b", ["no"])
    llm = WithBackup(_Fake("a", ["Ant", "onelli"]), backup)
    assert llm.model == "a"
    assert await _heard(llm) == ["Ant", "onelli"]
    assert await llm.generate(ASK) == "Antonelli"
    assert backup.asked == 0


async def test_a_busy_first_model_hands_over() -> None:
    llm = WithBackup(_Fake("a", [BUSY]), _Fake("b", ["Ant", "onelli"]))
    assert await _heard(llm) == ["Ant", "onelli"]
    assert await llm.generate(ASK) == "Antonelli"


async def test_half_an_answer_is_never_carried_on_by_the_other() -> None:
    backup = _Fake("b", ["Someone else"])
    heard = []
    with pytest.raises(LLMError) as failed:
        async for token in WithBackup(_Fake("a", ["Anto", BUSY]), backup).stream_chat(
            ASK
        ):
            heard.append(token)
    assert heard == ["Anto"]
    assert failed.value is BUSY
    assert backup.asked == 0


async def test_when_both_fail_the_reader_hears_the_first_ones_reason() -> None:
    down = LLMError("down", status_code=503)
    llm = WithBackup(_Fake("a", [BUSY]), _Fake("b", [down]))
    with pytest.raises(LLMError) as streamed:
        await _heard(llm)
    with pytest.raises(LLMError) as whole:
        await llm.generate(ASK)
    assert streamed.value is whole.value is BUSY


async def test_a_backup_that_breaks_off_says_so() -> None:
    broke = LLMError("broke off")
    with pytest.raises(LLMError) as failed:
        await _heard(WithBackup(_Fake("a", [BUSY]), _Fake("b", ["Ant", broke])))
    assert failed.value is broke


async def test_a_first_model_that_ends_without_a_word_hands_over() -> None:
    llm = WithBackup(_Fake("a", []), _Fake("b", ["Ant"]))
    assert await _heard(llm) == ["Ant"]
    assert await llm.generate(ASK) == "Ant"


@pytest.mark.parametrize("says", [[], [LLMError("down", status_code=503)]])
async def test_two_silent_models_are_silence_as_one_is(says: list, caplog) -> None:
    # The chat has its own words for an answer that never came
    llm = WithBackup(_Fake("a", []), _Fake("b", says))
    assert await _heard(llm) == []
    assert await llm.generate(ASK) == ""
    assert caplog.text.count("The backup b failed too") == 2


class _Drops(_Fake):
    """Groq's stream when the connection goes: the SDK leaves httpx's own error."""

    async def stream_chat(self, messages, **_options):
        for part in self.says:
            yield part
        raise httpx.ReadTimeout("stalled")


async def test_a_stream_that_stalls_before_its_first_word_hands_over() -> None:
    assert await _heard(WithBackup(_Drops("a", []), _Fake("b", ["Ant"]))) == ["Ant"]
    down = LLMError("down", status_code=503)
    with pytest.raises(LLMError, match="first word") as failed:
        await _heard(WithBackup(_Drops("a", []), _Fake("b", [down])))
    assert failed.value is not down


async def test_a_stream_that_drops_half_way_fails_as_it_did_without_a_backup() -> None:
    backup = _Fake("b", ["Someone else"])
    with pytest.raises(httpx.ReadTimeout):
        await _heard(WithBackup(_Drops("a", ["Anto"]), backup))
    assert backup.asked == 0


async def test_a_backup_with_no_words_leaves_the_first_ones_reason(caplog) -> None:
    # All its tokens spent on thinking, then a proper end
    body = _lines(_part(reasoning_content="Let me see"), "[DONE]")
    streams = _service(lambda _r: httpx.Response(200, content=body))
    empty = _service(
        lambda _r: httpx.Response(
            200, json={"choices": [{"message": {"content": None}}]}
        )
    )
    with pytest.raises(LLMError) as streamed:
        await _heard(WithBackup(_Fake("a", [BUSY]), streams))
    with pytest.raises(LLMError) as whole:
        await WithBackup(_Fake("a", [BUSY]), empty).generate(ASK)
    assert streamed.value is whole.value is BUSY
    assert caplog.text.count("The backup big failed too (no words)") == 2


async def test_what_was_wrong_with_the_backup_is_logged(caplog) -> None:
    refused = _service(lambda _r: httpx.Response(403, json={"error": "account 123"}))
    with pytest.raises(LLMError):
        await _heard(WithBackup(_Fake("a", [BUSY]), refused))
    assert "The backup big failed too (403)" in caplog.text
    assert "123" not in caplog.text


async def test_the_backup_doesnt_hide_a_first_model_thats_gone() -> None:
    with pytest.raises(LLMError):
        await WithBackup(_Fake("a", [BUSY]), _Fake("b", ["ok"])).health_check()


def _service(
    answer: Callable[[httpx.Request], httpx.Response],
) -> OpenAICompatibleProvider:
    client = httpx.AsyncClient(transport=httpx.MockTransport(answer))
    return OpenAICompatibleProvider("https://ai.example/v1/", "big", "k", client=client)


def _lines(*events: dict | str) -> bytes:
    said = (e if isinstance(e, str) else json.dumps(e) for e in events)
    return "".join(f"data: {e}\n\n" for e in said).encode()


def _part(**delta: str | None) -> dict:
    return {"choices": [{"index": 0, "delta": delta}]}


async def test_the_stream_gives_the_answer_and_not_the_thinking() -> None:
    asked = []

    def answer(request: httpx.Request) -> httpx.Response:
        asked.append(request)
        body = _lines(
            _part(role="assistant", content=""),
            _part(reasoning_content="Let me see"),
            _part(content="Ant"),
            _part(content="onelli"),
            {"choices": [], "usage": {"total_tokens": 9}},
            "[DONE]",
            _part(content="never read"),
        )
        return httpx.Response(200, content=b": hello\n\n" + body)

    assert await _heard(_service(answer)) == ["Ant", "onelli"]
    assert str(asked[0].url) == "https://ai.example/v1/chat/completions"
    assert asked[0].headers["authorization"] == "Bearer k"
    sent = json.loads(asked[0].content)
    assert sent["model"] == "big"
    assert sent["stream"] is True
    assert sent["max_tokens"] == 1024
    assert sent["messages"][1] == {"role": "user", "content": "Who won?"}


@pytest.mark.parametrize(
    "said", ['{"a": 1}', ' {"a": 1}\n', '```json\n{"a": 1}\n```', '```\n{"a": 1}```']
)
async def test_json_comes_back_bare_without_asking_for_a_mode(said: str) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        assert "response_format" not in json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": said}}]})

    assert await _service(answer).generate(ASK, json_mode=True) == '{"a": 1}'
    # Words are left as they came
    assert await _service(answer).generate(ASK) == said


@pytest.mark.parametrize("code", [401, 429, 500])
async def test_a_refusal_is_an_llm_error_without_the_services_words(code: int) -> None:
    llm = _service(
        lambda _r: httpx.Response(
            code, headers={"retry-after": "7"}, json={"error": "account 123"}
        )
    )
    for call in (_heard(llm), llm.generate(ASK)):
        with pytest.raises(LLMError) as failed:
            await call
        assert failed.value.status_code == code
        assert failed.value.retry_after == 7
        assert "123" not in str(failed.value)


@pytest.mark.parametrize(
    "body", [b"data: not json\n\n", _lines({"error": {"message": "x"}}), _lines("[1]")]
)
async def test_a_stream_that_cant_be_read_is_an_llm_error(body: bytes) -> None:
    with pytest.raises(LLMError):
        await _heard(_service(lambda _r: httpx.Response(200, content=body)))


@pytest.mark.parametrize(
    "reply",
    [
        httpx.Response(302, headers={"location": "https://ai.example/login"}),
        httpx.Response(200, json={"success": False}),
        httpx.Response(200, html="<p>Hello</p>"),
        httpx.Response(200, content=b""),
    ],
)
async def test_a_reply_thats_no_answer_is_an_llm_error(reply: httpx.Response) -> None:
    llm = WithBackup(_Fake("a", [BUSY]), _service(lambda _r: reply))
    for call in (_heard(llm), llm.generate(ASK)):
        with pytest.raises(LLMError) as failed:
            await call
        assert failed.value is BUSY


async def test_an_answer_cut_short_is_an_error_and_a_whole_one_isnt() -> None:
    def closing(*events: dict | str) -> OpenAICompatibleProvider:
        return _service(lambda _r: httpx.Response(200, content=_lines(*events)))

    heard = []
    with pytest.raises(LLMError, match="part way"):
        async for token in closing(_part(content="Ant")).stream_chat(ASK):
            heard.append(token)
    assert heard == ["Ant"]
    # Either end is a proper one: the last part's reason, or the closing line
    said = {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}]}
    assert await _heard(closing(_part(content="Ant"), said)) == ["Ant"]
    assert await _heard(closing(_part(content="Ant"), "[DONE]")) == ["Ant"]


async def test_a_service_that_cant_be_reached_is_an_llm_error() -> None:
    def down(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no route")

    for call in (_heard(_service(down)), _service(down).generate(ASK)):
        with pytest.raises(LLMError):
            await call


@pytest.fixture
def no_backup_here(monkeypatch: pytest.MonkeyPatch) -> None:
    """A developer's own backup and limits, in the shell, stay out of these tests."""
    for name in (*SET, "chat_rate_limit_global", "chat_daily_answer_limit"):
        monkeypatch.delenv(name.upper(), raising=False)
    needed = {
        "SUPABASE_URL": "https://x.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "key",
        "SECRET_KEY": "secret",
        "LLM_MODEL": "answer-model",
        "LLM_INTENT_MODEL": "intent-model",
        "GROQ_API_KEY": "gsk_test",
    }
    for name, value in needed.items():
        monkeypatch.setenv(name, value)


def _settings(**given: str | int) -> Settings:
    return Settings(_env_file=None, **given)


def test_only_the_chat_gets_a_backup_and_only_when_one_is_set(
    no_backup_here, monkeypatch
) -> None:
    monkeypatch.setattr("app.llm.factory.settings", _settings())
    assert isinstance(create_llm(backup_model=None), GroqProvider)

    monkeypatch.setattr("app.llm.factory.settings", _settings(**SET))
    # A script or an eval asks for no backup, so it measures the first model alone
    assert isinstance(create_llm(), GroqProvider)
    llm = create_llm("openai/gpt-oss-20b", backup_model="small")
    assert isinstance(llm, WithBackup)
    assert (llm.first.model, llm.backup.model) == ("openai/gpt-oss-20b", "small")
    # Groq's own retries would hold the question for up to two minutes
    assert llm.first.client.max_retries == 0
    assert create_llm().client.max_retries == 2


@pytest.mark.parametrize("left_out", sorted(SET))
def test_a_half_set_backup_stops_the_start(no_backup_here, left_out: str) -> None:
    with pytest.raises(ValidationError, match=left_out.upper()):
        _settings(**{k: v for k, v in SET.items() if k != left_out})


@pytest.mark.parametrize(
    "address", ["http://ai.example/v1", "ai.example/v1", "https://", "https://a b/v1"]
)
def test_the_backups_address_is_a_whole_https_one(no_backup_here, address: str) -> None:
    with pytest.raises(ValidationError, match="https"):
        _settings(**SET | {"llm_backup_base_url": address})


@pytest.mark.parametrize("key", ["ab cd", "ab\ncd", "abc\u2026"])
def test_a_key_that_cant_be_sent_stops_the_start(no_backup_here, key: str) -> None:
    with pytest.raises(ValidationError, match="LLM_BACKUP_API_KEY") as failed:
        _settings(**SET | {"llm_backup_api_key": key})
    assert "ab" not in str(failed.value)


def test_pasted_values_are_trimmed_and_blank_ones_are_unset(no_backup_here) -> None:
    pasted = _settings(**{name: f" {value}\n" for name, value in SET.items()})
    assert {name: getattr(pasted, name) for name in SET} == SET
    assert pasted.chat_daily_answer_limit == 80
    blank = _settings(**dict.fromkeys(SET, "  "))
    assert not any(getattr(blank, name) for name in SET)
    assert blank.chat_daily_answer_limit == 40
    with pytest.raises(ValidationError, match="LLM_BACKUP_API_KEY"):
        _settings(**SET | {"llm_backup_api_key": " "})


def test_a_backup_doubles_the_chats_limits_unless_theyre_set(no_backup_here) -> None:
    def limits(s: Settings) -> tuple[int, int]:
        return s.chat_rate_limit_global, s.chat_daily_answer_limit

    assert limits(_settings()) == (3, 40)
    assert limits(_settings(**SET)) == (6, 80)
    assert limits(_settings(**SET, chat_daily_answer_limit=0)) == (6, 0)
    assert limits(_settings(**SET, chat_rate_limit_global=4)) == (4, 80)
