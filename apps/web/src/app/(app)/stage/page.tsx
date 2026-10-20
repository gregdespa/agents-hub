import type { Metadata } from "next";
import type { LinkedApproval } from "@/components/inbox/linked-approvals";
import { PageHeader } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { StageView } from "@/components/stage/stage-view";
import { requireUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Stage" };

export default async function StagePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { supabase } = await requireUser();
  const { offer } = await searchParams;

  const [offersRes, approvalsRes] = await Promise.all([
    supabase
      .from("job_offers")
      .select("*")
      .order("fit_score", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("approvals")
      .select("id, kind, title, status, created_at, payload, ref_id, decided_at")
      .eq("ref_table", "job_offers")
      .order("created_at", { ascending: false }),
  ]);

  const approvalsByOffer: Record<string, LinkedApproval[]> = {};
  for (const a of approvalsRes.data ?? []) {
    if (a.ref_id) (approvalsByOffer[a.ref_id] ??= []).push(a);
  }

  return (
    <>
      <RealtimeRefresh tables={["approvals", "job_offers"]} channel="stage" />
      <PageHeader
        title="Stage"
        description="Offres de stage IA 2027, triées par adéquation avec ton CV. Tu postules toi-même."
      />
      {offersRes.error ? (
        <p className="rounded-lg border border-destructive/40 p-4 text-sm text-destructive">
          Lecture impossible : {offersRes.error.message}
        </p>
      ) : (
        <StageView
          offers={offersRes.data ?? []}
          approvalsByOffer={approvalsByOffer}
          initialOfferId={typeof offer === "string" ? offer : null}
        />
      )}
    </>
  );
}
