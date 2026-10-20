"use client";

import { useDraggable } from "@dnd-kit/core";
import { CalendarClockIcon, FileTextIcon, MapPinIcon, MoreHorizontalIcon } from "lucide-react";
import { LEAD_STATUSES, LEAD_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { LeadRow, LeadStatus } from "@hapaxio/shared/database";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FitScoreBadge } from "./fit-score-badge";

export type BoardLead = LeadRow & { pendingDrafts: number };

export function isOverdue(iso: string | null): boolean {
  return !!iso && new Date(iso).getTime() < Date.now();
}

type Props = {
  lead: BoardLead;
  onOpen: (id: string) => void;
  onMove: (id: string, status: LeadStatus) => void;
};

export function DraggableLeadCard({ lead, onOpen, onMove }: Props) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: lead.id, data: { status: lead.status } });
  return (
    <div ref={setNodeRef} className={cn("touch-manipulation [-webkit-touch-callout:none]", isDragging && "opacity-30")}>
      <LeadCardBody
        lead={lead}
        onOpen={onOpen}
        onMove={onMove}
        dragProps={{ ...attributes, ...listeners }}
      />
    </div>
  );
}

export function LeadCardBody({
  lead,
  onOpen,
  onMove,
  dragProps,
  overlay,
}: Partial<Props> & { lead: BoardLead; dragProps?: Record<string, unknown>; overlay?: boolean }) {
  const contact = [lead.contact_name, lead.role].filter(Boolean).join(" · ");
  return (
    <div
      {...dragProps}
      // Ouvrir la fiche : clic, Entrée ou Espace. Le glisser-déposer ne démarre qu'après quelques pixels.
      role="button"
      tabIndex={0}
      aria-roledescription="carte déplaçable"
      aria-describedby={undefined}
      aria-label={`${lead.company}, ${LEAD_STATUS_LABELS[lead.status]}. Ouvrir la fiche`}
      onClick={() => onOpen?.(lead.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen?.(lead.id);
        }
      }}
      className={cn(
        "group relative cursor-grab space-y-1.5 rounded-lg border bg-card p-3 text-left text-sm shadow-xs transition-colors outline-none select-none hover:border-foreground/20 focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing",
        overlay && "rotate-1 cursor-grabbing shadow-lg ring-1 ring-primary/40",
      )}
    >
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 leading-snug font-medium break-words">{lead.company}</p>
        <FitScoreBadge score={lead.fit_score} />
        {onMove && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                className="-mt-0.5 -mr-1 shrink-0"
                aria-label={`Changer le statut de ${lead.company}`}
                // Ne pas démarrer un glisser-déposer depuis le bouton du menu.
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
              >
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              // Le menu est rendu dans un portail : ses événements remontent quand même jusqu'à la carte.
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              <DropdownMenuLabel>Changer de statut</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={lead.status} onValueChange={(v) => onMove(lead.id, v as LeadStatus)}>
                {LEAD_STATUSES.map((s) => (
                  <DropdownMenuRadioItem key={s} value={s}>
                    {LEAD_STATUS_LABELS[s]}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {contact && <p className="truncate text-xs text-muted-foreground">{contact}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {lead.city && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <MapPinIcon className="size-3 shrink-0" />
            <span className="truncate">{lead.city}</span>
          </span>
        )}
        {lead.next_action_at && (
          <span
            className={cn("inline-flex items-center gap-1", isOverdue(lead.next_action_at) && "text-destructive")}
            title="Prochaine action"
          >
            <CalendarClockIcon className="size-3 shrink-0" />
            {formatDate(lead.next_action_at)}
          </span>
        )}
        {lead.pendingDrafts > 0 && (
          <span className="inline-flex items-center gap-1 text-primary" title="Brouillon en attente de validation">
            <FileTextIcon className="size-3 shrink-0" />
            {lead.pendingDrafts}
          </span>
        )}
      </div>
    </div>
  );
}
