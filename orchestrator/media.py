"""Voix et documents : transcription audio (Voxtral) et lecture de PDF (Mistral OCR), via l'API Mistral.

Le coût est renvoyé en euros pour être comptabilisé dans le plafond de dépense. Tarifs indicatifs (à vérifier sur
docs.mistral.ai) : Voxtral Mini Transcribe environ 0,003 $ la minute, OCR environ 1 $ les 1000 pages.
"""

import base64
from dataclasses import dataclass

import httpx

from .llm.base import LLMError

AUDIO_EXT = {
    "audio/webm": "webm",
    "audio/ogg": "ogg",
    "audio/mp4": "m4a",
    "audio/x-m4a": "m4a",
    "audio/aac": "aac",
    "audio/mpeg": "mp3",
    "audio/wav": "wav",
    "audio/x-wav": "wav",
    "audio/flac": "flac",
    "video/mp4": "mp4",
    "video/webm": "webm",
}
USD_PER_AUDIO_MIN = 0.003
USD_PER_OCR_PAGE = 0.001
MAX_AUDIO_BYTES = 20 * 1024 * 1024
MAX_PDF_BYTES = 20 * 1024 * 1024


@dataclass
class Transcript:
    text: str
    cost_usd: float


@dataclass
class Extract:
    text: str
    pages: int
    cost_usd: float


def _headers(api_key: str) -> dict[str, str]:
    if not api_key:
        raise LLMError("MISTRAL_API_KEY manquant")
    return {"Authorization": f"Bearer {api_key}"}


async def transcribe(
    data: bytes,
    mime: str,
    api_key: str,
    model: str,
    base_url: str = "https://api.mistral.ai/v1",
    language: str = "fr",
    client: httpx.AsyncClient | None = None,
) -> Transcript:
    ext = AUDIO_EXT.get(mime.lower())
    if not ext:
        raise LLMError(f"format audio non pris en charge : {mime}")
    owned = client is None
    client = client or httpx.AsyncClient(timeout=120)
    try:
        res = await client.post(
            f"{base_url}/audio/transcriptions",
            headers=_headers(api_key),
            files={"file": (f"voix.{ext}", data, mime)},
            data={"model": model, "language": language},
        )
    finally:
        if owned:
            await client.aclose()
    if res.status_code >= 400:
        raise LLMError(f"Mistral transcription {res.status_code} : {res.text[:200]}")
    body = res.json()
    usage = body.get("usage") or {}
    seconds = usage.get("prompt_audio_seconds")
    if seconds is None:
        seconds = max(1.0, len(data) / 16_000)  # estimation grossière quand la durée n'est pas renvoyée
    return Transcript((body.get("text") or "").strip(), float(seconds) / 60 * USD_PER_AUDIO_MIN)


async def extract_pdf(
    data: bytes,
    api_key: str,
    model: str,
    base_url: str = "https://api.mistral.ai/v1",
    client: httpx.AsyncClient | None = None,
) -> Extract:
    owned = client is None
    client = client or httpx.AsyncClient(timeout=180)
    payload = {
        "model": model,
        "document": {
            "type": "document_url",
            "document_url": "data:application/pdf;base64," + base64.b64encode(data).decode(),
        },
    }
    try:
        res = await client.post(f"{base_url}/ocr", headers=_headers(api_key), json=payload)
    finally:
        if owned:
            await client.aclose()
    if res.status_code >= 400:
        raise LLMError(f"Mistral OCR {res.status_code} : {res.text[:200]}")
    pages = res.json().get("pages") or []
    text = "\n\n".join((p.get("markdown") or "").strip() for p in pages).strip()
    return Extract(text, len(pages), len(pages) * USD_PER_OCR_PAGE)
