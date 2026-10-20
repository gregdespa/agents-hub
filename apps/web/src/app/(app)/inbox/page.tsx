import type { Metadata } from "next";
import { InboxView } from "@/components/inbox/inbox-view";
import type { InboxItem } from "@/components/inbox/approval-detail";
import { PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Validations" };

const DONE_LIMIT = 100;

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase } = await requireUser();
  const { id } = await searchParams;

  const [pendingRes, doneRes, agentsRes] = await Promise.all([
    supabase.from("approvals").select("*").eq("status", "pending").order("created_at", { ascending: false }),
    supabase
      .from("approvals")
      .select("*")
      .neq("status", "pending")
      .order("decided_at", { ascending: false, nullsFirst: false })
      .limit(DONE_LIMIT),
    supabase.from("agents").select("slug, name"),
  ]);
  const error = pendingRes.error ?? doneRes.error;
  const approvals = [...(pendingRes.data ?? []), ...(doneRes.data ?? [])];

  // Libellé de la ligne liée (entreprise du lead, offre), en une requête par table.
  const idsFor = (table: string) =>
    [...new Set(approvals.filter((a) => a.ref_table === table && a.ref_id).map((a) => a.ref_id as string))];
  const leadIds = idsFor("leads");
  const offerIds = idsFor("job_offers");
  const [leadsRes, offersRes] = await Promise.all([
    leadIds.length
      ? supabase.from("leads").select("id, company, contact_name").in("id", leadIds)
      : Promise.resolve({ data: [] as { id: string; company: string; contact_name: string | null }[] }),
    offerIds.length
      ? supabase.from("job_offers").select("id, title, company").in("id", offerIds)
      : Promise.resolve({ data: [] as { id: string; title: string; company: string }[] }),
  ]);

  const agentNames = new Map((agentsRes.data ?? []).map((a) => [a.slug, a.name]));
  const labels = new Map<string, string>();
  for (const l of leadsRes.data ?? []) labels.set(`leads:${l.id}`, `Lead : ${l.company}${l.contact_name ? ` (${l.contact_name})` : ""}`);
  for (const o of offersRes.data ?? []) labels.set(`job_offers:${o.id}`, `Offre : ${o.title} chez ${o.company}`);

  const items: InboxItem[] = approvals.map((a) => ({
    ...a,
    agentName: agentNames.get(a.agent_slug) ?? a.agent_slug,
    refLabel:
      a.ref_table === "social_posts"
        ? "Post dans le calendrier éditorial"
        : a.ref_table && a.ref_id
          ? (labels.get(`${a.ref_table}:${a.ref_id}`) ?? null)
          : null,
  }));

  return (
    <>
      <RealtimeRefresh tables={["approvals"]} channel="inbox" />
      <PageHeader
        title="Validations"
        description="Les brouillons des agents. Rien ne part sans toi : copie, envoie toi-même, puis approuve."
      />
      {error ? (
        <p className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">
          Lecture impossible : {error.message}
        </p>
      ) : (
        <InboxView items={items} initialId={typeof id === "string" ? id : null} />
      )}
    </>
  );
}
