"use client";

import { useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { Loader2Icon, SendIcon } from "lucide-react";
import { askJarvis } from "@/app/(app)/today/actions";
import { showFireToast } from "@/components/agents/fire-toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// Barre « Demande à Jarvis » : texte libre envoyé à la routine Jarvis.
export function AskJarvis() {
  const [text, setText] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const value = text.trim();
    if (!value || pending) return;
    startTransition(async () => {
      const result = await askJarvis(value);
      showFireToast(result, "Jarvis");
      // On garde le texte si la demande n'a pas été enregistrée.
      if (result.ok && result.fire.status !== "refused" && result.fire.status !== "failed") setText("");
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
  }

  return (
    <form onSubmit={submit} className="flex items-end gap-2 rounded-xl border bg-card p-2 transition-colors focus-within:border-ring">
      <label htmlFor="ask-jarvis" className="sr-only">
        Demande à Jarvis
      </label>
      <Textarea
        id="ask-jarvis"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Demande à Jarvis…"
        rows={1}
        maxLength={4000}
        className="max-h-40 min-h-9 flex-1 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
      />
      <Button type="submit" disabled={pending || !text.trim()} aria-label="Envoyer à Jarvis">
        {pending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
        <span className="hidden sm:inline">Envoyer</span>
      </Button>
    </form>
  );
}
