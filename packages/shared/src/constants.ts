// Libellés et listes partagés par le web et (plus tard) l'app mobile. Interface en français.

export const AGENT_SLUGS = ["jarvis", "veille", "leads", "stage", "social", "nutrition", "sport", "livres"] as const;
export type AgentSlug = (typeof AGENT_SLUGS)[number];

export function isAgentSlug(value: string): value is AgentSlug {
  return (AGENT_SLUGS as readonly string[]).includes(value);
}

export const TIMEZONE = "Europe/Paris";

export const TASK_STATUS_LABELS = { todo: "À faire", doing: "En cours", done: "Fait" } as const;
export const TASK_PROJECT_LABELS = { shakeup: "ShakeUp", hapaxio: "hapaxio", perso: "Perso", ecole: "École" } as const;
export const PRIORITY_LABELS = { 1: "Priorité", 2: "Normal", 3: "Si le temps le permet" } as const;

export const APPROVAL_KIND_LABELS = {
  email_draft: "Mail",
  post: "Post",
  application: "Candidature",
  calendar_block: "Créneau",
  other: "Autre",
} as const;
export const APPROVAL_STATUS_LABELS = {
  pending: "En attente",
  approved: "Approuvé",
  edited: "Modifié et approuvé",
  rejected: "Rejeté",
} as const;

export const NOTIFICATION_LEVEL_LABELS = { info: "Info", important: "Important", urgent: "Urgent" } as const;

export const LEAD_PROJECT_LABELS = { shakeup: "ShakeUp", hapaxio: "hapaxio" } as const;
export const LEAD_STATUSES = ["new", "contacted", "replied", "meeting", "won", "lost"] as const;
export const LEAD_STATUS_LABELS = {
  new: "Nouveau",
  contacted: "Contacté",
  replied: "A répondu",
  meeting: "Rendez-vous",
  won: "Gagné",
  lost: "Perdu",
} as const;

export const JOB_STATUSES = ["new", "applying", "applied", "interview", "offer", "rejected"] as const;
export const JOB_STATUS_LABELS = {
  new: "Nouvelle",
  applying: "Candidature en préparation",
  applied: "Envoyée",
  interview: "Entretien",
  offer: "Offre",
  rejected: "Refus",
} as const;

export const POST_PROJECT_LABELS = { shakeup: "ShakeUp", hapaxio: "hapaxio", perso: "Marque perso" } as const;
export const POST_STATUS_LABELS = { draft: "Brouillon", approved: "Approuvé", published: "Publié" } as const;

export const BOOK_STATUS_LABELS = { to_read: "À lire", reading: "En cours", done: "Lu" } as const;
export const GOAL_DOMAIN_LABELS = {
  nutrition: "Nutrition",
  sport: "Sport",
  stage: "Stage",
  business: "Business",
} as const;

// Intervalles de révision espacée (spec, agent Livres) : boîte -> jours avant la prochaine révision.
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 21] as const;

// Modèles proposés pour les agents (API Claude, facturation à l'usage). Haiku par défaut : le moins cher.
// Prix publics en dollars par million de jetons (entrée / sortie), affichés dans /agents.
export const AGENT_MODELS = [
  { id: "claude-haiku-5-5", label: "Haiku 5.5", hint: "Rapide et très économique", input: 0.1, output: 0.5 },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5", hint: "Bon équilibre qualité et prix", input: 2, output: 10 },
  { id: "claude-opus-5-5", label: "Opus 5.5", hint: "Meilleure synthèse et écriture", input: 4, output: 20 },
  { id: "claude-fable-5-1", label: "Fable 5.1", hint: "Le plus capable, le plus cher", input: 10, output: 50 },
] as const;
export type AgentModel = (typeof AGENT_MODELS)[number]["id"];
export const DEFAULT_AGENT_MODEL: AgentModel = "claude-haiku-5-5";

export function isAgentModel(value: string): value is AgentModel {
  return AGENT_MODELS.some((m) => m.id === value);
}

export function agentModelLabel(id: string | null | undefined): string {
  return AGENT_MODELS.find((m) => m.id === id)?.label ?? id ?? "—";
}

// Budget mensuel par défaut de l'API (settings.llm_budget.monthly_usd), modifiable dans /settings.
export const DEFAULT_MONTHLY_BUDGET_USD = 20;
