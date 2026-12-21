"""Découpage en morceaux de 300 à 500 jetons et empreinte de déduplication, sans LLM."""

import hashlib
import re


def approx_tokens(text: str) -> int:
    # Estimation sans tokenizer : environ 4 caractères par jeton en français comme en anglais.
    return max(1, len(text) // 4)


def text_hash(text: str) -> str:
    normalized = re.sub(r"\s+", " ", text.strip().lower())
    return hashlib.sha256(normalized.encode()).hexdigest()


def _split_long(paragraph: str, max_tokens: int) -> list[str]:
    """Coupe un paragraphe trop long aux fins de phrase, puis aux espaces en dernier recours."""
    sentences = re.split(r"(?<=[.!?])\s+", paragraph)
    out: list[str] = []
    current = ""
    for sentence in sentences:
        while approx_tokens(sentence) > max_tokens:
            cut = sentence.rfind(" ", 0, max_tokens * 4)
            cut = cut if cut > 0 else max_tokens * 4
            head, sentence = sentence[:cut].strip(), sentence[cut:].strip()
            if current:
                out.append(current)
                current = ""
            out.append(head)
        candidate = f"{current} {sentence}".strip()
        if approx_tokens(candidate) > max_tokens and current:
            out.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        out.append(current)
    return out


def chunk_text(text: str, min_tokens: int = 300, max_tokens: int = 500) -> list[str]:
    """Regroupe les paragraphes jusqu'à min_tokens sans dépasser max_tokens."""
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    pieces: list[str] = []
    for p in paragraphs:
        pieces.extend(_split_long(p, max_tokens) if approx_tokens(p) > max_tokens else [p])

    chunks: list[str] = []
    current = ""
    for piece in pieces:
        candidate = f"{current}\n\n{piece}".strip()
        if current and approx_tokens(candidate) > max_tokens:
            chunks.append(current)
            current = piece
        else:
            current = candidate
        if approx_tokens(current) >= min_tokens:
            chunks.append(current)
            current = ""
    if current:
        # Un reste trop court rejoint le morceau précédent s'il y a la place.
        if chunks and approx_tokens(chunks[-1] + current) <= max_tokens:
            chunks[-1] = f"{chunks[-1]}\n\n{current}"
        else:
            chunks.append(current)
    return chunks


def dedupe(chunks: list[str], seen: set[str] | None = None) -> list[tuple[str, str]]:
    """Renvoie (empreinte, texte) pour chaque morceau inédit."""
    seen = set() if seen is None else seen
    out = []
    for c in chunks:
        h = text_hash(c)
        if h not in seen:
            seen.add(h)
            out.append((h, c))
    return out
