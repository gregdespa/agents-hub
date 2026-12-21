"""Notes Markdown d'un dossier (Obsidian, notes perso…)."""

from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

from . import RawDocument

IGNORED_DIRS = {".git", ".obsidian", ".trash", "node_modules"}


def collect_markdown(root: Path, since: datetime | None = None) -> Iterator[RawDocument]:
    root = root.expanduser().resolve()
    for path in sorted(root.rglob("*.md")):
        if any(part in IGNORED_DIRS for part in path.relative_to(root).parts):
            continue
        mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=UTC)
        if since and mtime < since:
            continue
        text = path.read_text(encoding="utf-8", errors="replace").strip()
        if not text:
            continue
        rel = path.relative_to(root).as_posix()
        # Le titre (chemin) précède le texte : il aide l'extraction et la recherche.
        yield RawDocument(source=f"note:{rel}", date=mtime, text=f"# {rel}\n\n{text}")
