"""Interface commune LLMClient et format neutre des messages.

Messages internes :
  {"role": "user", "content": str | [parts]}            parts : {"type": "text", "text"} | {"type": "image", "media_type", "data"}
  {"role": "assistant", "content": str, "tool_calls": [{"id", "name", "arguments": dict}]}
  {"role": "tool", "tool_call_id", "name", "content": str | [parts], "is_error": bool}
"""

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

Message = dict[str, Any]


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters: dict[str, Any]


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any]


@dataclass
class Usage:
    tokens_in: int = 0
    tokens_out: int = 0
    cached_tokens: int = 0

    def add(self, other: "Usage") -> None:
        self.tokens_in += other.tokens_in
        self.tokens_out += other.tokens_out
        self.cached_tokens += other.cached_tokens


@dataclass
class LLMEvent:
    type: Literal["text", "done"]
    text: str = ""
    # Renseignés sur l'événement "done" :
    tool_calls: list[ToolCall] = field(default_factory=list)
    usage: Usage = field(default_factory=Usage)
    stop_reason: str = ""
    content: str = ""  # texte complet du tour


class LLMError(Exception):
    def __init__(self, message: str, *, transient: bool = False):
        super().__init__(message)
        self.transient = transient


class LLMClient(Protocol):
    provider: str

    def stream(
        self,
        *,
        model: str,
        system: str,
        messages: list[Message],
        tools: list[ToolSpec],
        max_tokens: int,
        json_mode: bool = False,
    ) -> AsyncIterator[LLMEvent]: ...


async def complete(client: LLMClient, **kwargs: Any) -> LLMEvent:
    """Appel non diffusé : renvoie l'événement final."""
    final = LLMEvent(type="done")
    async for event in client.stream(**kwargs):
        if event.type == "done":
            final = event
    return final
