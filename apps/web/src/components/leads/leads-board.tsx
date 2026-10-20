"use client";

import { startTransition, useOptimistic, useRef, useState } from "react";
import { toast } from "sonner";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { LEAD_STATUSES, LEAD_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { LeadStatus } from "@hapaxio/shared/database";
import { updateLeadStatus } from "@/app/(app)/leads/actions";
import { setUrlParam } from "@/components/inbox/client-utils";
import type { LinkedApproval } from "@/components/inbox/linked-approvals";
import { cn } from "@/lib/utils";
import { DraggableLeadCard, LeadCardBody, type BoardLead } from "./lead-card";
import { LeadSheet } from "./lead-sheet";

type Props = {
  leads: BoardLead[];
  approvalsByLead: Record<string, LinkedApproval[]>;
  initialLeadId: string | null;
  // Lead ouvert par ?lead= mais masqué par le filtre de projet.
  focusLead: BoardLead | null;
};

function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (LEAD_STATUSES as readonly string[]).includes(value);
}

export function LeadsBoard({ leads, approvalsByLead, initialLeadId, focusLead }: Props) {
  const [optimisticLeads, moveOptimistic] = useOptimistic(
    leads,
    (state, { id, status }: { id: string; status: LeadStatus }) =>
      state.map((l) => (l.id === id ? { ...l, status } : l)),
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialLeadId);
  const [activeId, setActiveId] = useState<string | null>(null);

  // Lien vers /leads?lead=… alors que la page est déjà montée (état conservé entre navigations).
  const [prevInitialId, setPrevInitialId] = useState(initialLeadId);
  if (initialLeadId !== prevInitialId) {
    setPrevInitialId(initialLeadId);
    if (initialLeadId) setSelectedId(initialLeadId);
  }

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Sur téléphone : appui long pour saisir une carte, sinon le doigt fait défiler le tableau.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const selected =
    optimisticLeads.find((l) => l.id === selectedId) ?? (focusLead?.id === selectedId ? focusLead : null);
  const active = optimisticLeads.find((l) => l.id === activeId) ?? null;

  // Un relâchement de souris après un glisser peut produire un clic : on ne rouvre pas la fiche.
  const lastDragEnd = useRef(0);

  function open(id: string | null) {
    if (id && Date.now() - lastDragEnd.current < 250) return;
    setSelectedId(id);
    setUrlParam("lead", id);
  }

  function move(id: string, status: LeadStatus) {
    const lead = optimisticLeads.find((l) => l.id === id) ?? (focusLead?.id === id ? focusLead : null);
    if (!lead || lead.status === status) return;
    startTransition(async () => {
      moveOptimistic({ id, status });
      const res = await updateLeadStatus(id, status);
      if (!res.ok) toast.error(`Statut non modifié : ${res.error}`);
    });
  }

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    lastDragEnd.current = Date.now();
    const target = e.over?.id;
    if (isLeadStatus(target)) move(String(e.active.id), target);
  }

  return (
    <>
      <DndContext
        id="leads-board"
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
        accessibility={{
          screenReaderInstructions: {
            draggable: "Utilise le menu « Changer le statut » de la carte pour la déplacer au clavier.",
          },
        }}
      >
        {/* Le tableau défile horizontalement dans son conteneur, jamais la page. */}
        <div className="-mx-4 overflow-x-auto overscroll-x-contain px-4 pb-3 md:mx-0 md:px-0">
          <div className="flex w-max gap-3">
            {LEAD_STATUSES.map((status) => (
              <Column
                key={status}
                status={status}
                leads={optimisticLeads.filter((l) => l.status === status)}
                onOpen={open}
                onMove={move}
              />
            ))}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {active ? (
            <div className="w-64">
              <LeadCardBody lead={active} overlay />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <LeadSheet
        lead={selected}
        approvals={selected ? (approvalsByLead[selected.id] ?? []) : []}
        onClose={() => open(null)}
        onMove={move}
      />
    </>
  );
}

function Column({
  status,
  leads,
  onOpen,
  onMove,
}: {
  status: LeadStatus;
  leads: BoardLead[];
  onOpen: (id: string) => void;
  onMove: (id: string, status: LeadStatus) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={LEAD_STATUS_LABELS[status]}
      className={cn(
        "flex w-64 shrink-0 flex-col gap-2 rounded-xl border bg-muted/20 p-2 transition-colors",
        isOver && "border-primary/60 bg-primary/5",
      )}
    >
      <header className="flex items-center justify-between px-1 pt-0.5">
        <h2 className="text-sm font-medium">{LEAD_STATUS_LABELS[status]}</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{leads.length}</span>
      </header>
      <div className="flex min-h-20 flex-col gap-2">
        {leads.length === 0 ? (
          <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
            Dépose une carte ici
          </p>
        ) : (
          leads.map((lead) => <DraggableLeadCard key={lead.id} lead={lead} onOpen={onOpen} onMove={onMove} />)
        )}
      </div>
    </section>
  );
}
