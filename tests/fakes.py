"""Doublures de test : LLM scripté, graphe simulé, notifier qui enregistre."""

from collections.abc import AsyncIterator
from typing import Any

from orchestrator.kg_client import Context
from orchestrator.llm.base import LLMError, LLMEvent, ToolCall, Usage


class ScriptedLLM:
    """Renvoie, tour après tour, les réponses prévues : str (texte final), ToolCall(s) ou exception."""

    def __init__(self, provider: str, script: list[Any]):
        self.provider = provider
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []

    async def stream(self, **kwargs: Any) -> AsyncIterator[LLMEvent]:
        self.calls.append(kwargs)
        if not self.script:
            raise AssertionError("script épuisé")
        step = self.script.pop(0)
        if isinstance(step, Exception):
            raise step
        if isinstance(step, str):
            for word in step.split(" "):
                yield LLMEvent(type="text", text=word + " ")
            yield LLMEvent(
                type="done", content=step, usage=Usage(tokens_in=1000, tokens_out=100), stop_reason="stop"
            )
            return
        calls = step if isinstance(step, list) else [step]
        yield LLMEvent(
            type="done", tool_calls=calls, usage=Usage(tokens_in=1000, tokens_out=50), stop_reason="tool_use"
        )


def tc(name: str, **args: Any) -> ToolCall:
    return ToolCall(id=f"call{name[:4]}{len(args)}", name=name, arguments=args)


class FakeKG:
    configured = True

    def __init__(
        self, context: str = "- Hapaxio (projet) : dashboard Next.js", summaries: dict[str, Any] | None = None
    ):
        self.context = context
        self.episodes: list[tuple[str, str]] = []
        self.summaries = summaries or {}

    async def search_context(self, question: str, k: int = 8) -> Context:
        return Context(self.context, 3, 40, 12.0)

    async def add_episode(self, source: str, text: str) -> bool:
        self.episodes.append((source, text))
        return True

    async def call(self, tool: str, args: dict[str, Any]) -> Any:
        if tool == "get_summary":
            return self.summaries.get(args["scope"], {"found": False})
        if tool == "get_entity":
            return {"name": args["name"], "relations": []}
        raise LLMError("outil inconnu")


class RecordingNotifier:
    push_enabled = False

    def __init__(self) -> None:
        self.texts: list[str] = []
        self.approvals: list[dict[str, Any]] = []
        self.items: list[dict[str, str]] = []

    async def notify(
        self, kind: str, title: str, body: str, url: str = "/", extra: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        item = {"kind": kind, "title": title, "body": body, "url": url, **(extra or {})}
        self.items.append(item)
        return item

    async def text(self, title: str, message: str) -> None:
        self.texts.append(f"{title} : {message}")

    async def approval(self, a: dict[str, Any]) -> None:
        self.approvals.append(a)
