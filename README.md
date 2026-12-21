<div align="center">

<img src="docs/chat.png" alt="agents-hub: the chat, with the internship agent answering" width="100%">

<br>

![Python](https://img.shields.io/badge/Python-10173a?style=flat-square&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-10173a?style=flat-square&logo=fastapi&logoColor=white)
![Mistral](https://img.shields.io/badge/Mistral-10173a?style=flat-square&logo=mistralai&logoColor=fa520f)
![Neo4j](https://img.shields.io/badge/Neo4j-10173a?style=flat-square&logo=neo4j&logoColor=4581c3)
![MCP](https://img.shields.io/badge/MCP-10173a?style=flat-square&logo=anthropic&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-10173a?style=flat-square&logo=docker&logoColor=2496ed)
![Cloudflare](https://img.shields.io/badge/Cloudflare-10173a?style=flat-square&logo=cloudflare&logoColor=f38020)

</div>

Twelve agents, one memory, and nothing leaves without a tap.

**agents-hub** is my personal team of AI agents. An internship scout, a sales assistant, a social media writer, a
study helper, a nutrition and a training coach, a reading coach, a tech watch, and a few more. They run on Mistral,
they all read the same knowledge graph about my life and projects, and they live in an app on my phone. They read,
search and draft. They never send: every email, post, DM or calendar event becomes a card that I edit, approve or
reject.

The same memory is open to any Claude session over MCP. Tell claude.ai on the phone "add to my hackathons page that
we made the final", and the next session, on another account, already knows it.

| | |
|---|---|
| **Chat** | A router picks the agent and the model size (Mistral Small, Medium or Large 4) from the request |
| **Agents** | 12 agents declared in YAML: role, tools, model, keywords. Adding one takes no code |
| **Memory** | Neo4j knowledge graph with bge-m3 embeddings, served over MCP, rebuilt every night from raw episodes |
| **Approvals** | Every outbound action waits as an editable card, with a Web Push notification |
| **Connectors** | Gmail, Google Calendar, Outlook, Instagram and LinkedIn (PostZen), Composio, GitHub, WhatsApp, a headless browser |
| **Pages** | Free markdown pages (`cv`, `hackathons`, `projects`) that agents and Claude sessions read and append to |
| **Autofill** | A Chrome extension that fills internship applications and asks the agents for the questions it cannot answer |
| **Budget** | Daily and monthly spending caps, with an alert at 70 % and Large falling back to Medium |

<br>

## Nothing leaves without me

<img src="docs/approvals.png" alt="The approvals screen: a LinkedIn post, a calendar event and an application email waiting" width="100%">

Agents can read freely. Any tool that sends, publishes or changes something outside is listed under `approval` in
its connector, and the agent only gets back "submitted for approval, nothing was sent". The exact arguments are
stored, shown to me, editable, and executed as-is once I approve. Delete tools are blocked at the connector level, and
a rejected card never runs.

<br>

## How it works

```mermaid
flowchart LR
    P[Phone app<br/>PWA] -->|chat, approvals| O[Orchestrator<br/>FastAPI]
    X[Chrome extension] -->|/extension/*| O
    O -->|router + agent loop| M[Mistral<br/>Small · Medium · Large 4]
    O -->|read token| K[MCP server]
    O -->|outbound actions| A{Approval}
    A -->|approved| C[Connectors<br/>mail · calendar · social · WhatsApp]
    K --- G[(Neo4j graph<br/>+ pages)]
    K --- E[bge-m3<br/>Ollama, local]
    N[Nightly routines<br/>Claude] -->|write token| K
    CL[Any Claude session<br/>claude.ai · Claude Code] -->|pages token| K
```

**Memory without an LLM in the loop.** `search_context` embeds the question locally, takes the top hits among entities,
summaries, raw episodes and page chunks, expands one or two hops in the graph, ranks by similarity, freshness and
degree, and returns one fact per line under a token budget. No model is called, so reading the memory is free and
fast.

**Writing is slow on purpose.** The orchestrator drops every exchange into the graph as a raw episode. At 3 a.m. a
routine extracts entities and relations into a closed list of types, and at 5:30 another one consolidates them and
writes the morning brief. Every write belongs to a batch and is logged with its previous state, so a bad night can be
undone with one command. If the routines stop, a Mistral fallback ingests after 48 hours.

**Four tokens, four roles.** Agents read. The orchestrator reads and drops episodes. The nightly routines write.
Claude sessions read and manage pages, and nothing else. claude.ai connectors cannot send headers, so that last token
travels in a secret URL that a middleware turns back into a bearer token.

**Model by difficulty.** Mistral Small classifies the request and picks the agent. Each agent has a default model, the
request can raise it, and `/large` forces it. Past the daily cap, Large quietly becomes Medium until the next day.

<br>

## Does it work?

**It is live.** It is deployed on an Oracle Cloud free-tier ARM machine (4 cores, 24 GB), behind a Cloudflare
tunnel with no inbound port, and the app is protected by Cloudflare Access.

**The memory is fast.** On the production graph, `search_context` answers in 65 ms at the median and 527 ms at p95
over 25 queries, and in about 0.8 s from my laptop through the tunnel. The rule is under one second, checked by
`python -m kg.bench`.

**It is tested without the outside world.** 89 tests run with no network and no keys: an in-memory graph with hashing
embeddings, scripted LLMs, and real MCP connectors against local FastMCP servers. They cover routing, model fallback,
spending caps, the approval flow, undo, page search, the extension routes and the token roles.

**It stays cheap.** Spending is capped at 1 € a day and 15 € a month by default. Every call is priced and recorded,
including web searches, voice transcription and PDF reading.

<br>

## Running it

```bash
uv sync
cp .env.example .env        # at least MISTRAL_API_KEY and ORCHESTRATOR_TOKEN
uv run pytest               # no Neo4j, no keys needed
```

To try it without Neo4j or Ollama, with an in-memory graph:

```bash
KG_BACKEND=memory KG_FAKE_EMBEDDINGS=1 MCP_TOKEN_READ=$(openssl rand -hex 32) \
  MCP_TOKEN_WRITE=$(openssl rand -hex 32) uv run python -m mcp_server.server &
uv run uvicorn orchestrator.api:create_app --factory --port 8000   # then http://localhost:8000
```

In the chat, `@stage` picks an agent and `/large` forces Mistral Large. The full setup guide (deployment, Cloudflare,
phone install, connectors, nightly routines, plugging in Claude) is in [`docs/SETUP.md`](docs/SETUP.md) and
[`infra/README.md`](infra/README.md), in French.

<br>

## The road here

This is the second version. The first one, hapaxio, was a Next.js dashboard on Supabase with eight agents on the
Claude API, each writing to its own tables. Every agent saw a different slice of my life, the dashboard wanted a
laptop, and every run was billed on the API. agents-hub keeps the eight agents and their
prompts, swaps the tables for a shared graph, the dashboard for a phone app, and moves the heavy nightly work onto a
subscription. The v1 code is still in the git history.

<br>

## What it does not do

It has one user, and the interface and prompts are in French. The graph is only as good as the nightly extraction, and
pages are searched by their chunks but not turned into entities. WhatsApp goes through WAHA, which is unofficial and can
get a number banned, so it should be a secondary number. Connectors are tested against fake servers, not against every
real account type. Mistral Medium 3.5 is deprecated and will need replacing when its alias goes away.

MIT licensed.
