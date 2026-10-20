import type { BriefingRow } from "@hapaxio/shared/database";
import { Markdown } from "@/components/markdown";
import { EmptyState } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDate, formatTime } from "@/lib/format";

type Props = {
  morning: BriefingRow | null;
  evening: BriefingRow | null;
  today: string;
  // Onglet ouvert par défaut quand les deux existent.
  defaultTab: "morning" | "evening";
};

function BriefingMeta({ briefing, today }: { briefing: BriefingRow; today: string }) {
  const day = briefing.date === today ? "aujourd'hui" : `le ${formatDate(briefing.date, { weekday: "long" })}`;
  return (
    <p className="mb-3 text-xs text-muted-foreground">
      Écrit {day} à {formatTime(briefing.created_at)}
    </p>
  );
}

function BriefingBody({ briefing, today }: { briefing: BriefingRow; today: string }) {
  return (
    <div className="min-w-0">
      <BriefingMeta briefing={briefing} today={today} />
      <div className="overflow-x-auto [overflow-wrap:anywhere]">
        <Markdown>{briefing.content_md}</Markdown>
      </div>
    </div>
  );
}

export function BriefingCard({ morning, evening, today, defaultTab }: Props) {
  if (!morning && !evening) {
    return (
      <EmptyState>
        Pas encore de briefing. Jarvis écrit celui du matin à 07:30 et le bilan du soir à 21:30.
      </EmptyState>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Briefing</CardTitle>
      </CardHeader>
      <CardContent className="min-w-0">
        {morning && evening ? (
          <Tabs defaultValue={defaultTab}>
            <TabsList>
              <TabsTrigger value="morning">Matin</TabsTrigger>
              <TabsTrigger value="evening">Bilan du soir</TabsTrigger>
            </TabsList>
            <TabsContent value="morning" className="pt-3">
              <BriefingBody briefing={morning} today={today} />
            </TabsContent>
            <TabsContent value="evening" className="pt-3">
              <BriefingBody briefing={evening} today={today} />
            </TabsContent>
          </Tabs>
        ) : (
          <>
            {!morning && <p className="mb-2 text-sm font-medium">Bilan du soir</p>}
            <BriefingBody briefing={(morning ?? evening)!} today={today} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
