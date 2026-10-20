"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  ExternalLinkIcon,
  Loader2Icon,
  RefreshCwIcon,
  SendIcon,
  TriangleAlertIcon,
  UnlinkIcon,
} from "lucide-react";
import { toast } from "sonner";
import { connectTelegram, sendTelegramTest, unlinkTelegram } from "@/app/(app)/settings/actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";

export type TelegramStatus = {
  // Calculés côté serveur : aucun secret n'est transmis au navigateur.
  botConfigured: boolean;
  pushConfigured: boolean;
  urlProblem: string | null;
  botUsername: string | null;
  linkedAt: string | null;
  linked: boolean;
  // Lien de liaison encore valable (code généré il y a moins de 30 minutes).
  pendingLink: string | null;
};

function StatusRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex min-w-0 items-start gap-2 text-sm">
      {ok ? (
        <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
      ) : (
        <CircleDashedIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="font-medium">{label}</span> <span className="text-muted-foreground">— {detail}</span>
      </span>
    </li>
  );
}

const COMMANDS = [
  { cmd: "/aujourdhui", text: "priorités du briefing et tâches importantes" },
  { cmd: "/aide", text: "liste des commandes" },
  { cmd: "Photo", text: "repas analysé par l'agent nutrition (légende facultative)" },
  { cmd: "Texte libre", text: "transmis à Jarvis, qui répond dans Telegram" },
];

export function TelegramSection({ status }: { status: TelegramStatus }) {
  const router = useRouter();
  const [link, setLink] = useState<string | null>(status.pendingLink);
  const [pending, startTransition] = useTransition();
  const [busy, setBusy] = useState<"connect" | "test" | "unlink" | null>(null);

  const canConnect = status.botConfigured && !status.urlProblem;

  function run(kind: "connect" | "test" | "unlink") {
    setBusy(kind);
    startTransition(async () => {
      try {
        if (kind === "connect") {
          const res = await connectTelegram();
          if (!res.ok) toast.error(res.error);
          else {
            setLink(res.link);
            toast.success("Bot prêt : ouvre le lien pour lier ton compte");
          }
        } else if (kind === "test") {
          const res = await sendTelegramTest();
          if (!res.ok) toast.error(res.error);
          else toast.success("Message test envoyé");
        } else {
          const res = await unlinkTelegram();
          if (!res.ok) toast.error(res.error);
          else {
            setLink(null);
            toast.success("Compte Telegram délié");
          }
        }
      } finally {
        setBusy(null);
      }
    });
  }

  return (
    <div className="space-y-4">
      <ul className="space-y-1.5">
        <StatusRow
          ok={status.botConfigured}
          label="Bot"
          detail={
            status.botConfigured
              ? status.botUsername
                ? `@${status.botUsername}`
                : "configuré sur le serveur"
              : "non configuré : ajoute TELEGRAM_BOT_TOKEN et TELEGRAM_WEBHOOK_SECRET aux variables du serveur"
          }
        />
        <StatusRow
          ok={status.pushConfigured}
          label="Envoi des alertes"
          detail={status.pushConfigured ? "configuré dans la base" : "non configuré : se règle avec « Connecter Telegram »"}
        />
        <StatusRow
          ok={status.linked}
          label="Compte"
          detail={status.linked ? `lié${status.linkedAt ? ` depuis le ${formatDateTime(status.linkedAt)}` : ""}` : "non lié"}
        />
      </ul>

      {status.botConfigured && status.urlProblem && (
        <Alert variant="destructive">
          <TriangleAlertIcon />
          <AlertTitle>URL publique requise</AlertTitle>
          <AlertDescription>
            {status.urlProblem} Le bouton Connecter fonctionne depuis l&apos;app déployée (Vercel), pas en local.
          </AlertDescription>
        </Alert>
      )}

      {link && (
        <div className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
          <p className="font-medium">Dernière étape</p>
          <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Ouvre ce lien sur ton téléphone (valable 30 minutes) :</li>
          </ol>
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-full items-center gap-1 font-medium text-primary underline underline-offset-2"
          >
            <span className="truncate">{link.replace(/\?start=.*/, "")}</span>
            <ExternalLinkIcon className="size-3.5 shrink-0" />
          </a>
          <ol start={2} className="list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Appuie sur « Démarrer » dans Telegram.</li>
            <li>Le bot répond « Connecté à hapaxio ». Actualise cette page.</li>
          </ol>
          <Button type="button" variant="ghost" size="sm" onClick={() => router.refresh()}>
            <RefreshCwIcon />
            Actualiser
          </Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => run("connect")} disabled={!canConnect || pending}>
          {busy === "connect" ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          {status.linked ? "Reconnecter Telegram" : "Connecter Telegram"}
        </Button>
        {status.linked && (
          <Button type="button" variant="outline" onClick={() => run("test")} disabled={pending}>
            {busy === "test" && <Loader2Icon className="animate-spin" />}
            Envoyer un message test
          </Button>
        )}
        {(status.linked || link) && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" disabled={pending}>
                {busy === "unlink" ? <Loader2Icon className="animate-spin" /> : <UnlinkIcon />}
                Délier
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Délier Telegram ?</AlertDialogTitle>
                <AlertDialogDescription>
                  Le bot ignorera tes messages et n&apos;enverra plus d&apos;alertes. Tu pourras le reconnecter à tout moment.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Annuler</AlertDialogCancel>
                <AlertDialogAction onClick={() => run("unlink")}>Délier</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>

      <div className="space-y-1.5 border-t pt-4">
        <p className="text-xs font-medium text-muted-foreground">Dans Telegram</p>
        <ul className="space-y-1 text-sm">
          {COMMANDS.map((c) => (
            <li key={c.cmd} className="[overflow-wrap:anywhere]">
              <span className="font-mono text-xs">{c.cmd}</span>{" "}
              <span className="text-muted-foreground">: {c.text}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Le bot te prévient des urgences, t&apos;envoie les briefings du matin et du soir, et le résultat des repas
          photographiés depuis Telegram. Seul le compte lié est écouté.
        </p>
      </div>
    </div>
  );
}
