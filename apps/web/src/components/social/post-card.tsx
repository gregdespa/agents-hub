"use client";

import { useState } from "react";
import { POST_PROJECT_LABELS, POST_STATUS_LABELS } from "@hapaxio/shared/constants";
import type { ApprovalStatus, SocialPostRow } from "@hapaxio/shared/database";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { formatDateTime, formatTime } from "@/lib/format";
import { platformLabel } from "@/lib/settings";
import { cn } from "@/lib/utils";
import { PostEditor } from "./post-editor";

const STATUS_STYLE: Record<SocialPostRow["status"], string> = {
  draft: "border-dashed",
  approved: "border-primary/50",
  published: "opacity-60",
};

export function PostCard({
  post,
  approvalStatus,
  platforms,
  showDate = false,
}: {
  post: SocialPostRow;
  approvalStatus: ApprovalStatus | null;
  platforms: string[];
  showDate?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const when = post.scheduled_for ? (showDate ? formatDateTime(post.scheduled_for) : formatTime(post.scheduled_for)) : null;

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          className={cn(
            "w-full min-w-0 space-y-1.5 rounded-md border bg-card p-2 text-left text-xs transition-colors hover:border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            STATUS_STYLE[post.status],
          )}
        >
          <div className="flex flex-wrap items-center gap-1">
            {when && <span className="font-medium tabular-nums">{when}</span>}
            <span className="text-muted-foreground">{platformLabel(post.platform)}</span>
          </div>
          <p className="line-clamp-3 break-words text-foreground/90">{post.draft_md}</p>
          <div className="flex flex-wrap gap-1">
            <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
              {POST_PROJECT_LABELS[post.project]}
            </Badge>
            <Badge
              variant={post.status === "approved" ? "default" : post.status === "published" ? "secondary" : "ghost"}
              className="h-4 px-1.5 text-[10px]"
            >
              {POST_STATUS_LABELS[post.status]}
            </Badge>
            {post.auto_publish && post.status === "approved" && (
              <Badge variant="outline" className="h-4 border-primary/60 px-1.5 text-[10px] text-primary">
                publication auto
              </Badge>
            )}
          </div>
        </button>
      </SheetTrigger>
      <SheetContent
        side="right"
        className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
      >
        {/* Radix démonte le contenu à la fermeture : l'éditeur repart de la version enregistrée. */}
        <PostEditor
          post={post}
          approvalStatus={approvalStatus}
          platforms={platforms}
          onClose={() => setOpen(false)}
        />
      </SheetContent>
    </Sheet>
  );
}
