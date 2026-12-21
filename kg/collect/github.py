"""Repos GitHub : README, description et derniers commits (API REST, jeton en lecture seule)."""

import base64
from datetime import UTC, datetime

import httpx

from . import RawDocument

API = "https://api.github.com"


async def collect_github(repos: list[str], token: str | None, commits: int = 30) -> list[RawDocument]:
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    docs: list[RawDocument] = []
    async with httpx.AsyncClient(base_url=API, headers=headers, timeout=30) as gh:
        for full in repos:
            meta = (await gh.get(f"/repos/{full}")).raise_for_status().json()
            pushed = (
                datetime.fromisoformat(meta["pushed_at"].replace("Z", "+00:00"))
                if meta.get("pushed_at")
                else datetime.now(UTC)
            )
            header = (
                f"# Repo {full}\n\n{meta.get('description') or ''}\nLangage : {meta.get('language') or '?'}"
            )

            readme = await gh.get(f"/repos/{full}/readme")
            if readme.status_code == 200:
                text = base64.b64decode(readme.json()["content"]).decode("utf-8", errors="replace")
                docs.append(
                    RawDocument(source=f"github:{full}:README", date=pushed, text=f"{header}\n\n{text}")
                )

            log = await gh.get(f"/repos/{full}/commits", params={"per_page": commits})
            if log.status_code == 200:
                lines = [
                    f"{c['commit']['author']['date'][:10]} {c['commit']['message'].splitlines()[0]}"
                    for c in log.json()
                ]
                if lines:
                    docs.append(
                        RawDocument(
                            source=f"github:{full}:commits",
                            date=pushed,
                            text=f"{header}\n\nDerniers commits :\n" + "\n".join(lines),
                        )
                    )
    return docs
