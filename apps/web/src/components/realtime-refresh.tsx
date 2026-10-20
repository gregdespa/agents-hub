"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { TableName } from "@hapaxio/shared/database";
import { createClient } from "@/lib/supabase/client";

// Rafraîchit la page serveur quand une des tables change (Supabase Realtime, RLS appliquée).
// Tables publiées : notifications, approvals, briefings, agent_runs, tasks, meals, fire_requests.
export function RealtimeRefresh({ tables, channel }: { tables: TableName[]; channel: string }) {
  const router = useRouter();
  const key = tables.join(",");

  useEffect(() => {
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };

    let ch = supabase.channel(`rt:${channel}`);
    for (const table of key.split(",")) {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
    }
    ch.subscribe();

    return () => {
      clearTimeout(timer);
      supabase.removeChannel(ch);
    };
  }, [key, channel, router]);

  return null;
}
