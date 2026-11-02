// Types du schéma Supabase (supabase/migrations). À régénérer avec
// `supabase gen types typescript` une fois le projet créé ; garder les alias en bas de fichier.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Base = { id: string; owner_id: string; created_at: string };
// Colonnes remplies par défaut côté base : optionnelles à l'insertion.
type Defaults = "id" | "owner_id" | "created_at";
type Table<Row extends Base, Optional extends keyof Row = never> = {
  Row: Row;
  Insert: Omit<Row, Defaults | Optional> & Partial<Pick<Row, Defaults | Optional>>;
  Update: Partial<Row>;
  Relationships: [];
};

export type GoalDomain = "nutrition" | "sport" | "stage" | "business";
export type RunStatus = "ok" | "error";
export type BriefingKind = "morning" | "evening" | "weekly";
export type TaskStatus = "todo" | "doing" | "done";
export type TaskProject = "shakeup" | "hapaxio" | "perso" | "ecole";
export type ApprovalKind = "email_draft" | "post" | "application" | "calendar_block" | "other";
export type ApprovalStatus = "pending" | "approved" | "edited" | "rejected";
export type NotificationLevel = "info" | "important" | "urgent";
export type LeadProject = "shakeup" | "hapaxio";
export type LeadStatus = "new" | "contacted" | "replied" | "meeting" | "won" | "lost";
export type JobStatus = "new" | "applying" | "applied" | "interview" | "offer" | "rejected";
export type PostProject = "shakeup" | "hapaxio" | "perso";
export type PostStatus = "draft" | "approved" | "published";
export type MealStatus = "pending_analysis" | "analyzed";
export type WorkoutStatus = "planned" | "done";
export type BookStatus = "to_read" | "reading" | "done";
export type NoteBasis = "provided_text" | "general_knowledge";
export type FireStatus = "pending" | "sent" | "done" | "failed";
export type FireKind = "manual" | "scheduled";

export type BriefingPlan = {
  priorities?: string[];
  blocks?: { start: string; end: string; title: string }[];
  review_questions?: { book_id: string; question_id: string; question: string }[];
};
export type QuizItem = { id: string; question: string; answer: string; next_review_at: string; box: number };
export type JobFlag = { flag: string; detail?: string; blocking: boolean };
export type Exercise = { name: string; sets: { reps?: number; load_kg?: number; duration_s?: number }[] };
export type MealCorrection = Partial<{
  description: string;
  kcal: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}>;

export type SettingRow = Base & { updated_at: string; key: string; value: Json };
export type GoalRow = Base & { domain: GoalDomain; title: string; target: Json; active: boolean };
export type AgentRow = Base & {
  slug: string;
  name: string;
  role: string;
  enabled: boolean;
  schedule_cron: string[];
  schedule_label: string | null;
  model: string;
  last_run_at: string | null;
};
export type AgentRunRow = Base & {
  agent_slug: string;
  started_at: string;
  finished_at: string | null;
  status: RunStatus;
  summary: string | null;
  error: string | null;
};
export type BriefingRow = Base & {
  date: string;
  kind: BriefingKind;
  section: string | null;
  content_md: string;
  plan: BriefingPlan;
};
export type TaskRow = Base & {
  title: string;
  notes: string | null;
  due_at: string | null;
  status: TaskStatus;
  project: TaskProject | null;
  priority: 1 | 2 | 3;
  source: string;
  done_at: string | null;
};
export type ApprovalRow = Base & {
  agent_slug: string;
  kind: ApprovalKind;
  title: string;
  payload: Json;
  status: ApprovalStatus;
  decided_at: string | null;
  decision_note: string | null;
  ref_table: string | null;
  ref_id: string | null;
};
export type NotificationRow = Base & {
  agent_slug: string | null;
  level: NotificationLevel;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  pushed_at: string | null;
  // Poussée sur Telegram même si elle n'est pas urgente (réponse de Jarvis à une demande Telegram).
  push: boolean;
};
export type LeadRow = Base & {
  project: LeadProject;
  company: string;
  contact_name: string | null;
  contact_email: string | null;
  role: string | null;
  city: string | null;
  source_url: string | null;
  fit_score: number | null;
  fit_reason: string | null;
  status: LeadStatus;
  status_changed_at: string;
  next_action_at: string | null;
  notes: string | null;
};
export type JobOfferRow = Base & {
  company: string;
  title: string;
  location: string | null;
  country: string | null;
  url: string;
  posted_at: string | null;
  fit_score: number | null;
  fit_reason: string | null;
  requirements_flags: JobFlag[];
  status: JobStatus;
  notes: string | null;
};
export type SocialPostRow = Base & {
  platform: string;
  project: PostProject;
  language: "fr" | "en";
  draft_md: string;
  media_url: string | null;
  scheduled_for: string | null;
  status: PostStatus;
  published_url: string | null;
  source_facts: string | null;
  // Publication par l'agent social via LinkedIn à scheduled_for, cochée explicitement par Grégoire, post par post.
  auto_publish: boolean;
};
export type MealRow = Base & {
  eaten_at: string;
  photo_url: string | null;
  photo_public_id: string | null;
  description: string | null;
  kcal: number | null;
  kcal_low: number | null;
  kcal_high: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  confidence: number | null;
  status: MealStatus;
  user_correction: MealCorrection | null;
  source: "web" | "telegram";
};
export type WorkoutRow = Base & {
  date: string;
  status: WorkoutStatus;
  type: string;
  exercises: Exercise[];
  duration_min: number | null;
  rpe: number | null;
  notes: string | null;
  coach_comment: string | null;
};
export type BodyMetricRow = Base & {
  date: string;
  weight_kg: number | null;
  measures: Json;
  notes: string | null;
};
export type BookRow = Base & {
  title: string;
  author: string | null;
  status: BookStatus;
  source_file_url: string | null;
  user_notes: string | null;
};
export type BookNoteRow = Base & {
  book_id: string;
  summary_md: string;
  key_ideas: string[];
  practices: string[];
  quiz: QuizItem[];
  basis: NoteBasis;
};
export type NewsItemRow = Base & {
  date: string;
  title: string;
  url: string;
  source: string | null;
  published_at: string | null;
  summary: string | null;
  tags: string[];
  relevance: number | null;
  is_rumor: boolean;
  read_at: string | null;
  saved: boolean;
};
export type FireRequestRow = Base & {
  agent_slug: string;
  text: string;
  status: FireStatus;
  attempts: number;
  next_attempt_at: string;
  sent_at: string | null;
  last_error: string | null;
  kind: FireKind;
  scheduled_for: string | null;
  model: string | null;
  finished_at: string | null;
  turns: number | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  web_searches: number | null;
  cost_usd: number | null;
  result_text: string | null;
};

export type Database = {
  public: {
    Tables: {
      settings: Table<SettingRow, "updated_at">;
      goals: Table<GoalRow, "target" | "active">;
      agents: Table<AgentRow, "enabled" | "schedule_cron" | "schedule_label" | "model" | "last_run_at">;
      agent_runs: Table<AgentRunRow, "started_at" | "finished_at" | "summary" | "error">;
      briefings: Table<BriefingRow, "date" | "section" | "plan">;
      tasks: Table<TaskRow, "notes" | "due_at" | "status" | "project" | "priority" | "source" | "done_at">;
      approvals: Table<ApprovalRow, "payload" | "status" | "decided_at" | "decision_note" | "ref_table" | "ref_id">;
      notifications: Table<NotificationRow, "agent_slug" | "level" | "body" | "link" | "read_at" | "pushed_at" | "push">;
      leads: Table<
        LeadRow,
        | "contact_name"
        | "contact_email"
        | "role"
        | "city"
        | "source_url"
        | "fit_score"
        | "fit_reason"
        | "status"
        | "status_changed_at"
        | "next_action_at"
        | "notes"
      >;
      job_offers: Table<
        JobOfferRow,
        "location" | "country" | "posted_at" | "fit_score" | "fit_reason" | "requirements_flags" | "status" | "notes"
      >;
      social_posts: Table<
        SocialPostRow,
        "language" | "media_url" | "scheduled_for" | "status" | "published_url" | "source_facts" | "auto_publish"
      >;
      meals: Table<
        MealRow,
        | "eaten_at"
        | "photo_url"
        | "photo_public_id"
        | "description"
        | "kcal"
        | "kcal_low"
        | "kcal_high"
        | "protein_g"
        | "carbs_g"
        | "fat_g"
        | "confidence"
        | "status"
        | "user_correction"
        | "source"
      >;
      workouts: Table<WorkoutRow, "status" | "exercises" | "duration_min" | "rpe" | "notes" | "coach_comment">;
      body_metrics: Table<BodyMetricRow, "date" | "weight_kg" | "measures" | "notes">;
      books: Table<BookRow, "author" | "status" | "source_file_url" | "user_notes">;
      book_notes: Table<BookNoteRow, "key_ideas" | "practices" | "quiz">;
      news_items: Table<
        NewsItemRow,
        "date" | "source" | "published_at" | "summary" | "tags" | "relevance" | "is_rumor" | "read_at" | "saved"
      >;
      fire_requests: Table<
        FireRequestRow,
        | "status"
        | "attempts"
        | "next_attempt_at"
        | "sent_at"
        | "last_error"
        | "kind"
        | "scheduled_for"
        | "model"
        | "finished_at"
        | "turns"
        | "input_tokens"
        | "output_tokens"
        | "cache_read_tokens"
        | "cache_write_tokens"
        | "web_searches"
        | "cost_usd"
        | "result_text"
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      owner_id: { Args: Record<PropertyKey, never>; Returns: string };
      is_owner: { Args: Record<PropertyKey, never>; Returns: boolean };
      purge_lost_leads: { Args: Record<PropertyKey, never>; Returns: number };
      configure_push: { Args: { p_url: string; p_secret: string }; Returns: undefined };
      push_configured: { Args: Record<PropertyKey, never>; Returns: boolean };
      configure_tick: { Args: { p_url: string; p_secret: string }; Returns: undefined };
      tick_configured: { Args: Record<PropertyKey, never>; Returns: boolean };
      pin_login: { Args: { p_pin: string }; Returns: "ok" | "invalid" | "locked" | "disabled" };
      owner_email: { Args: Record<PropertyKey, never>; Returns: string | null };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

export type TableName = keyof Database["public"]["Tables"];
export type Row<T extends TableName> = Database["public"]["Tables"][T]["Row"];
export type Insert<T extends TableName> = Database["public"]["Tables"][T]["Insert"];
export type Update<T extends TableName> = Database["public"]["Tables"][T]["Update"];
