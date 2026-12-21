"""Client Mistral (API compatible OpenAI) derrière l'interface LLMClient."""

import hashlib
import json
from collections.abc import AsyncIterator
from typing import Any

import openai
from openai import AsyncOpenAI

from .base import LLMError, LLMEvent, Message, ToolCall, ToolSpec, Usage


def _mistral_id(raw: str) -> str:
    # Mistral exige des identifiants d'appel de 9 caractères alphanumériques.
    if len(raw) == 9 and raw.isalnum():
        return raw
    return hashlib.sha1(raw.encode()).hexdigest()[:9]


def _user_content(content: Any) -> Any:
    if isinstance(content, str):
        return content
    out = []
    for part in content:
        if part["type"] == "text":
            out.append({"type": "text", "text": part["text"]})
        elif part["type"] == "image":
            out.append({"type": "image_url", "image_url": f"data:{part['media_type']};base64,{part['data']}"})
    return out


def to_openai_messages(system: str, messages: list[Message]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = [{"role": "system", "content": system}]
    pending_images: list[dict[str, Any]] = []
    for m in messages:
        role = m["role"]
        if role != "tool" and pending_images:
            out.append(
                {
                    "role": "user",
                    "content": [{"type": "text", "text": "Fichiers renvoyés par l'outil :"}, *pending_images],
                }
            )
            pending_images = []
        if role == "user":
            out.append({"role": "user", "content": _user_content(m["content"])})
        elif role == "assistant":
            msg: dict[str, Any] = {"role": "assistant", "content": m.get("content") or ""}
            if m.get("tool_calls"):
                msg["tool_calls"] = [
                    {
                        "id": _mistral_id(c["id"]),
                        "type": "function",
                        "function": {
                            "name": c["name"],
                            "arguments": json.dumps(c["arguments"], ensure_ascii=False),
                        },
                    }
                    for c in m["tool_calls"]
                ]
            out.append(msg)
        elif role == "tool":
            content = m["content"]
            if isinstance(content, list):
                texts = [p["text"] for p in content if p["type"] == "text"]
                pending_images += [_user_content([p])[0] for p in content if p["type"] == "image"]
                content = "\n".join(texts) or "(fichier joint ci-après)"
            if m.get("is_error"):
                content = f"ERREUR : {content}"
            out.append(
                {
                    "role": "tool",
                    "tool_call_id": _mistral_id(m["tool_call_id"]),
                    "name": m["name"],
                    "content": content,
                }
            )
    if pending_images:
        out.append(
            {
                "role": "user",
                "content": [{"type": "text", "text": "Fichiers renvoyés par l'outil :"}, *pending_images],
            }
        )
    return out


class MistralClient:
    provider = "mistral"

    def __init__(
        self, api_key: str, base_url: str = "https://api.mistral.ai/v1", client: AsyncOpenAI | None = None
    ):
        if not api_key and client is None:
            raise LLMError("MISTRAL_API_KEY manquant")
        self._client = client or AsyncOpenAI(api_key=api_key, base_url=base_url, max_retries=2, timeout=120)

    async def stream(
        self,
        *,
        model: str,
        system: str,
        messages: list[Message],
        tools: list[ToolSpec],
        max_tokens: int,
        json_mode: bool = False,
    ) -> AsyncIterator[LLMEvent]:
        params: dict[str, Any] = {
            "model": model,
            "messages": to_openai_messages(system, messages),
            "max_tokens": max_tokens,
            "temperature": 0.3,
            "stream": True,
        }
        if tools:
            params["tools"] = [
                {
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description[:1024],
                        "parameters": t.parameters,
                    },
                }
                for t in tools
            ]
        if json_mode:
            params["response_format"] = {"type": "json_object"}

        text: list[str] = []
        calls: dict[int, dict[str, str]] = {}
        usage = Usage()
        stop = ""
        try:
            stream = await self._client.chat.completions.create(**params)
            async for chunk in stream:
                if getattr(chunk, "usage", None):
                    usage = Usage(
                        tokens_in=chunk.usage.prompt_tokens or 0,
                        tokens_out=chunk.usage.completion_tokens or 0,
                    )
                if not chunk.choices:
                    continue
                choice = chunk.choices[0]
                delta = choice.delta
                if delta and delta.content:
                    piece = (
                        delta.content
                        if isinstance(delta.content, str)
                        else "".join(getattr(p, "text", "") or "" for p in delta.content)
                    )
                    if piece:
                        text.append(piece)
                        yield LLMEvent(type="text", text=piece)
                for tc in (delta.tool_calls or []) if delta else []:
                    slot = calls.setdefault(tc.index, {"id": "", "name": "", "arguments": ""})
                    if tc.id:
                        slot["id"] = tc.id
                    if tc.function and tc.function.name:
                        slot["name"] = tc.function.name
                    if tc.function and tc.function.arguments:
                        slot["arguments"] += tc.function.arguments
                if choice.finish_reason:
                    stop = choice.finish_reason
        except openai.APIStatusError as e:
            raise LLMError(
                f"Mistral {e.status_code} : {e.message}", transient=e.status_code in (429, 500, 502, 503, 504)
            ) from e
        except openai.APIConnectionError as e:
            raise LLMError(f"Mistral injoignable : {e}", transient=True) from e

        tool_calls = []
        for i in sorted(calls):
            c = calls[i]
            try:
                args = json.loads(c["arguments"] or "{}")
            except json.JSONDecodeError:
                args = {"_invalid_json": c["arguments"]}
            tool_calls.append(
                ToolCall(id=c["id"] or _mistral_id(f"{i}{c['name']}"), name=c["name"], arguments=args)
            )
        yield LLMEvent(
            type="done", tool_calls=tool_calls, usage=usage, stop_reason=stop, content="".join(text)
        )
