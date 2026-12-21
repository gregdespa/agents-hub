-- Observabilité : un appel LLM par ligne, écrit par orchestrator/obs.py.
-- À exécuter une fois dans la console ClickHouse Cloud (ou clickhouse-client --multiquery < llm_calls.sql).

CREATE TABLE IF NOT EXISTS llm_calls
(
    ts             DateTime64(3, 'UTC'),
    conversation   String,
    agent          LowCardinality(String),
    provider       LowCardinality(String),   -- mistral
    model          LowCardinality(String),
    turn           UInt8,
    mode           LowCardinality(String),   -- chat | scheduled | router
    tokens_in      UInt32,
    tokens_out     UInt32,
    cached_tokens  UInt32,
    cost_eur       Float64,
    latency_ms     UInt32,
    context_tokens UInt32,                   -- jetons de contexte du graphe injectés (premier tour)
    kg_hits        UInt16,                   -- faits du graphe injectés
    tool_calls     UInt8,
    error          String,
    kg_latency_ms  UInt32                    -- durée de search_context (premier tour)
)
ENGINE = MergeTree
PARTITION BY toYYYYMM(ts)
ORDER BY (ts, agent)
TTL toDateTime(ts) + INTERVAL 18 MONTH;

-- Coût par jour et par modèle
CREATE OR REPLACE VIEW v_cost_by_day AS
SELECT
    toDate(ts, 'Europe/Paris') AS day,
    provider,
    model,
    count()                     AS calls,
    sum(tokens_in)              AS tokens_in,
    sum(tokens_out)             AS tokens_out,
    round(sum(cost_eur), 4)     AS cost_eur
FROM llm_calls
GROUP BY day, provider, model
ORDER BY day DESC, cost_eur DESC;

-- Part des demandes envoyées à Mistral Large (premier tour des conversations)
CREATE OR REPLACE VIEW v_large_share AS
SELECT
    toDate(ts, 'Europe/Paris')                                   AS day,
    countIf(turn = 1)                                            AS requests,
    countIf(turn = 1 AND model LIKE 'mistral-large%')            AS large_requests,
    round(large_requests / greatest(requests, 1), 3)             AS large_share,
    round(sumIf(cost_eur, model LIKE 'mistral-large%'), 4)       AS large_cost_eur
FROM llm_calls
WHERE mode = 'chat'
GROUP BY day
ORDER BY day DESC;

-- Latence de search_context et volume de contexte injecté (objectif : p95 < 1 000 ms)
CREATE OR REPLACE VIEW v_kg_latency AS
SELECT
    toDate(ts, 'Europe/Paris')              AS day,
    count()                                 AS requests,
    round(quantile(0.5)(kg_latency_ms))     AS p50_ms,
    round(quantile(0.95)(kg_latency_ms))    AS p95_ms,
    round(avg(context_tokens))              AS avg_context_tokens,
    round(avg(kg_hits), 1)                  AS avg_facts,
    countIf(kg_hits = 0)                    AS empty_contexts
FROM llm_calls
WHERE turn = 1 AND mode = 'chat'
GROUP BY day
ORDER BY day DESC;

-- Erreurs récentes par fournisseur
CREATE OR REPLACE VIEW v_errors AS
SELECT ts, agent, provider, model, error
FROM llm_calls
WHERE error != ''
ORDER BY ts DESC
LIMIT 200;
