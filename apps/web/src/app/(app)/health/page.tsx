import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, EmptyState } from "@/components/page-header";
import { RealtimeRefresh } from "@/components/realtime-refresh";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requireUser } from "@/lib/auth";
import { addDays, formatDate, parisDayRange, todayParis } from "@/lib/format";
import { dayTotals, parseNutritionTarget } from "@/lib/nutrition";
import { MealCapture } from "@/components/health/meal-capture";
import { MealCard } from "@/components/health/meal-card";
import { NutritionSummary } from "@/components/health/nutrition-summary";
import { WorkoutForm } from "@/components/health/workout-form";
import { WorkoutCard } from "@/components/health/workout-card";
import { BodyMetricForm } from "@/components/health/body-metric-form";
import { BodyMetricList } from "@/components/health/body-metric-list";
import { WeightChart } from "@/components/health/weight-chart";
import { WeeklyReview } from "@/components/health/weekly-review";

export const metadata: Metadata = { title: "Santé" };

export default async function HealthPage() {
  const { supabase } = await requireUser();
  const today = todayParis();
  const { start, end } = parisDayRange(today);

  const [meals, goal, planned, done, metrics, weekly] = await Promise.all([
    supabase.from("meals").select("*").gte("eaten_at", start).lt("eaten_at", end).order("eaten_at", { ascending: true }),
    supabase
      .from("goals")
      .select("*")
      .eq("domain", "nutrition")
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // Prévues à venir, plus celles de la semaine passée restées non faites.
    supabase
      .from("workouts")
      .select("*")
      .eq("status", "planned")
      .gte("date", addDays(today, -7))
      .order("date", { ascending: true })
      .limit(14),
    supabase.from("workouts").select("*").eq("status", "done").order("date", { ascending: false }).limit(10),
    supabase
      .from("body_metrics")
      .select("*")
      .gte("date", addDays(today, -90))
      .order("date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("briefings")
      .select("*")
      .eq("kind", "weekly")
      .in("section", ["nutrition", "sport"])
      .order("date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(10),
  ]);

  const loadError = [meals, goal, planned, done, metrics, weekly].find((r) => r.error)?.error;
  const mealRows = meals.data ?? [];
  const totals = dayTotals(mealRows);
  const target = parseNutritionTarget(goal.data?.target);
  const plannedRows = planned.data ?? [];
  const doneRows = done.data ?? [];
  const metricRows = metrics.data ?? [];
  const weeklyRows = weekly.data ?? [];
  const latestNutrition = weeklyRows.find((b) => b.section === "nutrition") ?? null;
  const latestSport = weeklyRows.find((b) => b.section === "sport") ?? null;

  return (
    <div className="min-w-0">
      <RealtimeRefresh tables={["meals", "workouts"]} channel="health" />
      <PageHeader title="Santé" description={`Repas, séances et suivi corporel · ${formatDate(today, { weekday: "long" })}`} />

      {loadError && (
        <p className="mb-4 rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          Lecture incomplète : {loadError.message}
        </p>
      )}

      <Tabs defaultValue="meals" className="gap-4">
        <TabsList className="grid h-10! w-full grid-cols-4">
          <TabsTrigger value="meals">Repas</TabsTrigger>
          <TabsTrigger value="workouts">Séances</TabsTrigger>
          <TabsTrigger value="body">Corps</TabsTrigger>
          <TabsTrigger value="reviews">Bilans</TabsTrigger>
        </TabsList>

        <TabsContent value="meals" className="space-y-4">
          <MealCapture />
          <NutritionSummary totals={totals} target={target} goalTitle={goal.data?.title ?? null} />
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">Repas du jour</h2>
            {mealRows.length === 0 ? (
              <EmptyState>
                Aucun repas aujourd&apos;hui. Prends une photo de ton assiette : l&apos;agent nutrition estime les calories
                et les macros en quelques minutes.
              </EmptyState>
            ) : (
              <ul className="space-y-3">
                {mealRows.map((meal) => (
                  <li key={meal.id}>
                    <MealCard meal={meal} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="workouts" className="space-y-6">
          <WorkoutForm today={today} />
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">Prévues</h2>
            {plannedRows.length === 0 ? (
              <EmptyState>
                Aucune séance prévue. Le coach planifie la semaine le dimanche soir ; tu peux aussi en ajouter une
                ci-dessus.
              </EmptyState>
            ) : (
              <ul className="space-y-3">
                {plannedRows.map((w) => (
                  <li key={w.id}>
                    <WorkoutCard workout={w} today={today} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground">Réalisées</h2>
            {doneRows.length === 0 ? (
              <EmptyState>Aucune séance enregistrée pour l&apos;instant.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {doneRows.map((w) => (
                  <li key={w.id}>
                    <WorkoutCard workout={w} today={today} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="body" className="space-y-6">
          <WeightChart
            points={metricRows
              .filter((m) => m.weight_kg !== null)
              .map((m) => ({ date: m.date, weight: Number(m.weight_kg) }))}
          />
          <BodyMetricForm today={today} />
          <BodyMetricList metrics={[...metricRows].reverse().slice(0, 8)} />
        </TabsContent>

        <TabsContent value="reviews" className="space-y-4">
          <WeeklyReview title="Nutrition" briefing={latestNutrition} agent="L'agent nutrition" />
          <WeeklyReview title="Sport" briefing={latestSport} agent="Le coach sportif" />
          {!target && (
            <p className="text-sm text-muted-foreground">
              Les bilans comparent la semaine à tes objectifs.{" "}
              <Link href="/settings" className="text-primary underline-offset-4 hover:underline">
                Définir les objectifs
              </Link>
            </p>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
