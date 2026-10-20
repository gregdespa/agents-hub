"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2Icon, SparklesIcon } from "lucide-react";
import { toast } from "sonner";
import { POST_PROJECT_LABELS } from "@hapaxio/shared/constants";
import type { PostProject } from "@hapaxio/shared/database";
import { preparePost } from "@/app/(app)/social/actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { platformLabel } from "@/lib/settings";

const ALL = "all";
const PROJECTS = Object.keys(POST_PROJECT_LABELS) as PostProject[];

// Filtres par fil et plateforme, dans l'URL (conservent la semaine affichée).
export function SocialFilters({ platforms }: { platforms: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  function set(name: string, value: string) {
    const next = new URLSearchParams(params);
    if (value === ALL) next.delete(name);
    else next.set(name, value);
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Select value={params.get("fil") ?? ALL} onValueChange={(v) => set("fil", v)}>
        <SelectTrigger aria-label="Filtrer par fil" size="sm" className="min-w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Tous les fils</SelectItem>
          {PROJECTS.map((p) => (
            <SelectItem key={p} value={p}>
              {POST_PROJECT_LABELS[p]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={params.get("plateforme") ?? ALL} onValueChange={(v) => set("plateforme", v)}>
        <SelectTrigger aria-label="Filtrer par plateforme" size="sm" className="min-w-36">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Toutes les plateformes</SelectItem>
          {platforms.map((p) => (
            <SelectItem key={p} value={p}>
              {platformLabel(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

// « Préparer un post » : sujet libre envoyé à l'agent Réseaux sociaux.
export function PreparePostButton({ platforms }: { platforms: string[] }) {
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [project, setProject] = useState<string>(ALL);
  const [platform, setPlatform] = useState<string>(ALL);
  const [pending, startTransition] = useTransition();

  function submit() {
    startTransition(async () => {
      const res = await preparePost({
        subject,
        project: project === ALL ? null : project,
        platform: platform === ALL ? null : platform,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if (res.status === "sent") toast.success(res.message);
      else toast.info(res.message);
      setOpen(false);
      setSubject("");
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <SparklesIcon />
          Préparer un post
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Préparer un post</DialogTitle>
          <DialogDescription>
            L&apos;agent rédige un brouillon à partir d&apos;un fait vérifiable. Il ne publie rien.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="prepare-subject">Sujet</Label>
            <Textarea
              id="prepare-subject"
              rows={4}
              value={subject}
              placeholder="La nouvelle page de validation de hapaxio, livrée cette semaine…"
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="prepare-project">Fil</Label>
              <Select value={project} onValueChange={setProject}>
                <SelectTrigger id="prepare-project" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Au choix de l&apos;agent</SelectItem>
                  {PROJECTS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {POST_PROJECT_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="prepare-platform">Plateforme</Label>
              <Select value={platform} onValueChange={setPlatform}>
                <SelectTrigger id="prepare-platform" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>Par défaut</SelectItem>
                  {platforms.map((p) => (
                    <SelectItem key={p} value={p}>
                      {platformLabel(p)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending || subject.trim().length < 3}>
              {pending && <Loader2Icon className="animate-spin" />}
              Envoyer à l&apos;agent
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
