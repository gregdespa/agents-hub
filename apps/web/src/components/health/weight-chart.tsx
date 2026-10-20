"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatDate } from "@/lib/format";

type Point = { date: string; weight: number };

function fmtKg(n: number) {
  return `${n.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} kg`;
}

// Courbe du poids sur 90 jours. Une seule série : pas de légende, le titre la nomme.
export function WeightChart({ points }: { points: Point[] }) {
  const data = points.filter((p) => Number.isFinite(p.weight)).map((p) => ({ ...p, t: Date.parse(`${p.date}T12:00:00Z`) }));
  const last = data[data.length - 1];
  const first = data[0];
  const delta = last && first && data.length > 1 ? last.weight - first.weight : null;

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-sm font-medium">Poids · 90 jours</h2>
        {last && (
          <p className="text-sm tabular-nums">
            <span className="font-semibold">{fmtKg(last.weight)}</span>
            {delta !== null && (
              <span className="text-muted-foreground">
                {" "}
                · {delta > 0 ? "+" : delta < 0 ? "−" : "±"}
                {fmtKg(Math.abs(delta))} depuis le {formatDate(first.date)}
              </span>
            )}
          </p>
        )}
      </div>

      {data.length < 2 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {data.length === 0
            ? "Aucune pesée sur les 90 derniers jours. Saisis ton poids ci-dessous pour démarrer la courbe."
            : "Une seule pesée pour l'instant : la courbe apparaît dès la deuxième."}
        </p>
      ) : (
        <div className="h-56 w-full" role="img" aria-label={`Courbe du poids, dernière valeur ${fmtKg(last.weight)}`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
              <XAxis
                dataKey="t"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(t: number) => formatDate(new Date(t))}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              <YAxis
                dataKey="weight"
                domain={[(min: number) => Math.floor(min - 1), (max: number) => Math.ceil(max + 1)]}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={44}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
                contentStyle={{
                  background: "var(--popover)",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                  color: "var(--popover-foreground)",
                  fontSize: 12,
                }}
                labelFormatter={(t) => formatDate(new Date(Number(t)), { weekday: "short" })}
                formatter={(value) => [fmtKg(Number(value)), "Poids"]}
              />
              <Line
                type="monotone"
                dataKey="weight"
                stroke="var(--primary)"
                strokeWidth={2}
                dot={data.length <= 30 ? { r: 3, fill: "var(--primary)", strokeWidth: 0 } : false}
                activeDot={{ r: 5, stroke: "var(--card)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
