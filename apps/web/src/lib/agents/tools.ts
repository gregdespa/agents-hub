import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { AgentSlug } from "@hapaxio/shared/constants";

// Outils de chaque agent (moindre privilège, règle commune n°10) :
//  - sql : lecture et écriture de la base hapaxio avec le rôle restreint hapaxio_agent (tous) ;
//  - fetch_file : photos de repas et fichiers de livres sur Cloudinary (nutrition, livres) ;
//  - web_search / web_fetch : outils web de l'API, exécutés chez Anthropic (veille, leads, stage) ;
//  - serveurs MCP facultatifs (Gmail, agenda, Lusha, GitHub, LinkedIn…) déclarés dans MCP_SERVERS_<SLUG>.

type Toolset = { web?: { maxSearches: number }; files?: boolean };

export const AGENT_TOOLSETS: Record<AgentSlug, Toolset> = {
  jarvis: {},
  veille: { web: { maxSearches: 10 } },
  leads: { web: { maxSearches: 15 } },
  stage: { web: { maxSearches: 15 } },
  social: {},
  nutrition: { files: true },
  sport: {},
  livres: { files: true },
};

export const SQL_TOOL: Anthropic.Beta.BetaTool = {
  name: "sql",
  description:
    "Exécute du SQL PostgreSQL sur la base hapaxio (schéma public) et renvoie les lignes en JSON. " +
    "Une ou plusieurs instructions séparées par des points-virgules. Lecture libre ; écriture limitée par les " +
    "droits du rôle des agents (aucune suppression, pas de modification des réglages). Ajoute `returning id` " +
    "aux insert, et un `limit` aux select volumineux.",
  input_schema: {
    type: "object",
    properties: { query: { type: "string", description: "Requête SQL complète." } },
    required: ["query"],
    additionalProperties: false,
  },
  strict: true,
};

export const FETCH_FILE_TOOL: Anthropic.Beta.BetaTool = {
  name: "fetch_file",
  description:
    "Télécharge un fichier stocké par hapaxio sur Cloudinary (meals.photo_url ou books.source_file_url) et " +
    "le renvoie : image, PDF ou texte. N'accepte aucune autre URL.",
  input_schema: {
    type: "object",
    properties: { url: { type: "string", description: "URL signée lue en base (https://res.cloudinary.com/…)." } },
    required: ["url"],
    additionalProperties: false,
  },
  strict: true,
};

export const SqlInput = z.object({ query: z.string().min(1) });
export const FetchFileInput = z.object({ url: z.string().min(1) });

// Recherche web : la version à filtrage dynamique n'existe pas sur Haiku.
function webTools(model: string, maxSearches: number): Anthropic.Beta.BetaToolUnion[] {
  if (model === "claude-haiku-5-5") {
    return [
      { type: "web_search_20250305", name: "web_search", max_uses: maxSearches },
      { type: "web_fetch_20250910", name: "web_fetch", max_uses: maxSearches },
    ];
  }
  return [
    { type: "web_search_20260209", name: "web_search", max_uses: maxSearches },
    { type: "web_fetch_20260209", name: "web_fetch", max_uses: maxSearches },
  ];
}

// MCP_SERVERS_<SLUG> = [{"name": "gmail", "url": "https://…", "token": "…", "tools": ["GMAIL_FETCH_EMAILS"]}]
// tools (facultatif) : liste blanche des outils du serveur ; sans elle, tous ses outils sont exposés.
const McpServers = z.array(
  z.object({
    name: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/, "nom MCP : lettres, chiffres, _ et -"),
    url: z.url().refine((u) => u.startsWith("https://"), "URL MCP en https"),
    token: z.string().min(1).optional(),
    tools: z.array(z.string().min(1)).optional(),
  }),
);
export type McpServer = z.infer<typeof McpServers>[number];

export function mcpServersFor(slug: AgentSlug, env: Record<string, string | undefined> = process.env): McpServer[] {
  const raw = env[`MCP_SERVERS_${slug.toUpperCase()}`]?.trim();
  if (!raw) return [];
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`MCP_SERVERS_${slug.toUpperCase()} : JSON invalide`);
  }
  const parsed = McpServers.safeParse(json);
  if (!parsed.success) {
    throw new Error(`MCP_SERVERS_${slug.toUpperCase()} : ${parsed.error.issues[0]?.message ?? "format invalide"}`);
  }
  return parsed.data;
}

export type AgentRequestTools = {
  tools: Anthropic.Beta.BetaToolUnion[];
  mcpServers: Anthropic.Beta.BetaRequestMCPServerURLDefinition[];
};

export function toolsFor(slug: AgentSlug, model: string, env: Record<string, string | undefined> = process.env): AgentRequestTools {
  const set = AGENT_TOOLSETS[slug];
  const tools: Anthropic.Beta.BetaToolUnion[] = [SQL_TOOL];
  if (set.files) tools.push(FETCH_FILE_TOOL);
  if (set.web) tools.push(...webTools(model, set.web.maxSearches));

  const servers = mcpServersFor(slug, env);
  for (const server of servers) {
    tools.push({
      type: "mcp_toolset",
      mcp_server_name: server.name,
      ...(server.tools
        ? {
            default_config: { enabled: false },
            configs: Object.fromEntries(server.tools.map((name) => [name, { enabled: true }])),
          }
        : {}),
    });
  }
  const mcpServers = servers.map((server) => ({
    type: "url" as const,
    name: server.name,
    url: server.url,
    ...(server.token ? { authorization_token: server.token } : {}),
  }));
  return { tools, mcpServers };
}
