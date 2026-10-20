import type { Metadata } from "next";
import Link from "next/link";
import { LEAD_PROJECT_LABELS } from "@hapaxio/shared/constants";
import type { LeadProject, LeadRow } from "@hapaxio/shared/database";
import type { LinkedApproval } from "@/components/inbox/linked-approvals";
import type { BoardLead } from "@/components/leads/lead-card";
import { AddLeadDialog, SearchLeadsDialog } from "@/components/leads/lead-dialogs";
import { LeadsBoard } from "@/components/leads/leads-board";
import { EmptyState, PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Leads" };

const FILTERS: { value: LeadProject | "all"; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "shakeup", label: LEAD_PROJECT_LABELS.shakeup },
  { value: "hapaxio", label: LEAD_PROJECT_LABELS.hapaxio },
];

function isProject(value: unknown): value is LeadProject {
  return value === "shakeup" || value === "hapaxio";
}

export default async function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase } = await requireUser();
  const params = await searchParams;
  const project = isProject(params.project) ? params.project : null;
  const leadParam = typeof params.lead === "string" ? params.lead : null;

  let query = supabase
    .from("leads")
    .select("*")
    .order("fit_score", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (project) query = query.eq("project", project);

  const [leadsRes, approvalsRes] = await Promise.all([
    query,
    supabase
      .from("approvals")
      .select("id, kind, title, status, created_at, payload, ref_id, decided_at")
      .eq("ref_table", "leads")
      .order("created_at", { ascending: false }),
  ]);

  const approvalsByLead: Record<string, LinkedApproval[]> = {};
  for (const a of approvalsRes.data ?? []) {
    if (a.ref_id) (approvalsByLead[a.ref_id] ??= []).push(a);
  }
  const toBoard = (l: LeadRow): BoardLead => ({
    ...l,
    pendingDrafts: (approvalsByLead[l.id] ?? []).filter((a) => a.status === "pending").length,
  });
  const leads = (leadsRes.data ?? []).map(toBoard);

  // Fiche demandée par ?lead= mais hors du filtre de projet : on la charge à part.
  let focusLead: BoardLead | null = null;
  if (leadParam && !leads.some((l) => l.id === leadParam) && /^[0-9a-f-]{36}$/i.test(leadParam)) {
    const { data } = await supabase.from("leads").select("*").eq("id", leadParam).maybeSingle();
    if (data) focusLead = toBoard(data);
  }

  return (
    <>
      <RealtimeRefresh tables={["approvals", "leads"]} channel="leads" />
      <PageHeader
        title="Leads"
        description="Prospects ShakeUp et hapaxio. Glisse une carte pour changer son statut."
        actions={
          <>
            <AddLeadDialog defaultProject={project ?? "shakeup"} />
            <SearchLeadsDialog />
          </>
        }
      />

      <nav aria-label="Filtrer par projet" className="mb-4 flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const active = (project ?? "all") === f.value;
          return (
            <Link
              key={f.value}
              href={f.value === "all" ? "/leads" : `/leads?project=${f.value}`}
              aria-current={active ? "page" : undefined}
              className={cn(buttonVariants({ variant: active ? "secondary" : "ghost", size: "sm" }), active && "font-semibold")}
              scroll={false}
            >
              {f.label}
            </Link>
          );
        })}
        <span className="ml-auto self-center text-xs text-muted-foreground">
          {leads.length} lead{leads.length > 1 ? "s" : ""}
        </span>
      </nav>

      {leadsRes.error ? (
        <p className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">
          Lecture impossible : {leadsRes.error.message}
        </p>
      ) : (
        <>
          {leads.length === 0 && (
            <div className="mb-4">
              <EmptyState>
                Aucun lead{project ? ` ${LEAD_PROJECT_LABELS[project]}` : ""} pour l&apos;instant. Lance « Chercher des
                leads » avec une demande précise, ou ajoute un prospect à la main.
              </EmptyState>
            </div>
          )}
          <LeadsBoard
            key={project ?? "all"}
            leads={leads}
            approvalsByLead={approvalsByLead}
            initialLeadId={leadParam}
            focusLead={focusLead}
          />
        </>
      )}
    </>
  );
}
