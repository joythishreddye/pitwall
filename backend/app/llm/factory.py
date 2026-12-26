from app.config import settings
from app.llm.backup import WithBackup
from app.llm.base import LLMProvider
from app.llm.groq import GroqProvider
from app.llm.openai_compatible import OpenAICompatibleProvider


def create_llm(
    model: str | None = None, *, backup_model: str | None = None
) -> LLMProvider:
    """Create an LLM provider from the configured provider, model and effort.

    Args:
        model: Override the configured answer model (e.g. the intent model).
        backup_model: The backup service's model to ask when this one fails, when
            one is set. The chat passes it; the evals and scripts don't, so what
            they measure is always the first model.
    """
    provider = settings.llm_provider.lower()
    if provider != "groq":
        raise ValueError(f"Unknown LLM provider: {provider}. Supported: groq")

    first = {
        "model": model or settings.llm_model,
        "reasoning_effort": settings.llm_reasoning_effort,
    }
    url, key = settings.llm_backup_base_url, settings.llm_backup_api_key
    if not (backup_model and url and key):
        return GroqProvider(**first)
    # Groq's SDK waits out a full minute before it tries again; the backup answers now
    return WithBackup(
        GroqProvider(**first, max_retries=0),
        OpenAICompatibleProvider(url, backup_model, key),
    )
