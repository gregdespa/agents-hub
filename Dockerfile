# Image unique (arm64 et amd64) pour le serveur MCP et l'orchestrateur (API et app web).
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv
WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY kg ./kg
COPY mcp_server ./mcp_server
COPY orchestrator ./orchestrator
COPY web ./web
COPY routines ./routines
RUN uv sync --frozen --no-dev \
 && useradd --create-home --uid 10001 app \
 && mkdir -p /app/data/state /app/data/cache \
 && chown -R app:app /app/data
USER app
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000 8800
CMD ["uvicorn", "orchestrator.api:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
