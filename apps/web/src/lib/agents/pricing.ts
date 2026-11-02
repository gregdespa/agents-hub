// Estimation du coût d'une exécution à partir de l'usage renvoyé par l'API (dollars).
// Tarifs publics par million de jetons ; écriture du cache = 1,25 × l'entrée (cache de 5 minutes).
// Haiku 5.5 : tarif majoré au-delà de 100 000 jetons d'entrée dans une même requête.
// Ce n'est qu'une estimation : la facture fait foi (console.anthropic.com > Usage).

type Rates = { input: number; output: number; cacheRead: number; cacheWrite: number };

const RATES: Record<string, Rates> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5 },
};

const HAIKU_LONG_PROMPT_TOKENS = 100_000;
const HAIKU_LONG_MULTIPLIER = 5; // 0,10 $ -> 0,50 $ en entrée, 0,50 $ -> 2,50 $ en sortie
export const WEB_SEARCH_USD = 10 / 1000;

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  costUsd: number;
};

export type ResponseUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

export function emptyUsage(): UsageTotals {
  return { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, costUsd: 0 };
}

// Coût d'une réponse (une requête à l'API).
export function responseCost(model: string, usage: ResponseUsage): number {
  const base = RATES[model] ?? RATES["claude-fable-5-1"]; // modèle inconnu : on surestime plutôt que l'inverse
  const cacheRead = usage.cache_read_input_tokens ?? 0;
  const cacheWrite = usage.cache_creation_input_tokens ?? 0;
  const prompt = usage.input_tokens + cacheRead + cacheWrite;
  const k = model === "claude-haiku-5-5" && prompt > HAIKU_LONG_PROMPT_TOKENS ? HAIKU_LONG_MULTIPLIER : 1;
  const searches = usage.server_tool_use?.web_search_requests ?? 0;
  return (
    (usage.input_tokens * base.input * k +
      usage.output_tokens * base.output * k +
      cacheRead * base.cacheRead * k +
      cacheWrite * base.cacheWrite * k) /
      1_000_000 +
    searches * WEB_SEARCH_USD
  );
}

export function addUsage(totals: UsageTotals, model: string, usage: ResponseUsage): UsageTotals {
  return {
    inputTokens: totals.inputTokens + usage.input_tokens,
    outputTokens: totals.outputTokens + usage.output_tokens,
    cacheReadTokens: totals.cacheReadTokens + (usage.cache_read_input_tokens ?? 0),
    cacheWriteTokens: totals.cacheWriteTokens + (usage.cache_creation_input_tokens ?? 0),
    webSearches: totals.webSearches + (usage.server_tool_use?.web_search_requests ?? 0),
    costUsd: totals.costUsd + responseCost(model, usage),
  };
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null) return "—";
  if (value > 0 && value < 0.01) return "< 0,01 $";
  return `${value.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
}
