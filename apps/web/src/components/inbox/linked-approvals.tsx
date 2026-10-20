import Link from "next/link";
import { ArrowUpRightIcon } from "lucide-react";
import { APPROVAL_KIND_LABELS, APPROVAL_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { ApprovalRow } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";
import { payloadText } from "@/lib/approvals";
import { formatDate } from "@/lib/format";
import { KIND_ICONS, MAIN_FIELD, STATUS_BADGE } from "./kind-meta";

export type LinkedApproval = Pick<
  ApprovalRow,
  "id" | "kind" | "title" | "status" | "created_at" | "payload" | "ref_id" | "decided_at"
>;

// Brouillons liés à une fiche (lead, offre) : aperçu court et lien vers /inbox.
export function LinkedApprovals({ approvals }: { approvals: LinkedApproval[] }) {
  if (approvals.length === 0) {
    return <p className="text-sm text-muted-foreground">Aucun brouillon lié.</p>;
  }
  return (
    <ul className="space-y-2">
      {approvals.map((a) => {
        const Icon = KIND_ICONS[a.kind];
        const main = MAIN_FIELD[a.kind];
        const excerpt = main ? payloadText(a.payload, main) : "";
        const subject = a.kind === "email_draft" ? payloadText(a.payload, "subject") : "";
        return (
          <li key={a.id}>
            <Link
              href={`/inbox?id=${a.id}`}
              className="group block space-y-1 rounded-lg border p-3 transition-colors hover:bg-muted/50"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={APPROVAL_KIND_LABELS[a.kind]} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.title}</span>
                <Badge variant={STATUS_BADGE[a.status]} className="shrink-0">
                  {APPROVAL_STATUS_LABELS[a.status]}
                </Badge>
              </div>
              {subject && <p className="truncate text-xs">Objet : {subject}</p>}
              {excerpt && <p className="line-clamp-3 text-xs whitespace-pre-line text-muted-foreground">{excerpt}</p>}
              <p className="flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
                {formatDate(a.created_at)} · Ouvrir dans les validations
                <ArrowUpRightIcon className="size-3" />
              </p>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
