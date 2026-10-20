import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

// Score d'adéquation 0-100 (leads et offres de stage).
export function FitScoreBadge({ score, className }: { score: number | null; className?: string }) {
  if (score == null) {
    return (
      <Badge variant="outline" className={cn("text-muted-foreground", className)} title="Score non calculé">
        –
      </Badge>
    );
  }
  const variant = score >= 75 ? "default" : score >= 50 ? "secondary" : "outline";
  return (
    <Badge variant={variant} className={cn("tabular-nums", className)} title={`Score d'adéquation : ${score} / 100`}>
      {score}
    </Badge>
  );
}
