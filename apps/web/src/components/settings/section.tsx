import type { ReactNode } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card id={id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 space-y-1.5", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

// Pied de formulaire : erreur éventuelle, annuler, enregistrer.
export function SaveBar({
  dirty,
  pending,
  error,
  onSave,
  onReset,
  label = "Enregistrer",
}: {
  dirty: boolean;
  pending: boolean;
  error?: string | null;
  onSave: () => void;
  onReset?: () => void;
  label?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
      {error && <p className="mr-auto text-sm text-destructive">{error}</p>}
      {!error && dirty && <p className="mr-auto text-xs text-muted-foreground">Modifications non enregistrées</p>}
      {onReset && dirty && (
        <Button type="button" variant="ghost" onClick={onReset} disabled={pending}>
          Annuler
        </Button>
      )}
      <Button type="button" onClick={onSave} disabled={!dirty || pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        {label}
      </Button>
    </div>
  );
}
