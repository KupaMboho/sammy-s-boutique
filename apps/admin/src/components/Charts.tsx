import { PAYMENT_METHOD_LABELS, type PaymentMix, formatCents } from "@sammys/core";
import { Banknote, CreditCard, Landmark, type LucideIcon, Smartphone, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usd } from "../lib/format";
import { chartColours } from "../lib/theme";

const shortDay = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T12:00:00Z`),
  );

/** Revenue so far through the period: a line with dots over a soft fill. */
export function GrowthChart({
  points,
}: {
  readonly points: readonly { readonly date: string; readonly totalCents: number }[];
}) {
  const data = points.map((p) => ({ date: shortDay(p.date), total: p.totalCents / 100 }));
  return (
    <div className="h-64" role="img" aria-label="Revenue so far, day by day">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={chartColours.sales} stopOpacity={0.28} />
              <stop offset="100%" stopColor={chartColours.sales} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke={chartColours.grid} strokeDasharray="3 3" />
          <XAxis
            dataKey="date"
            tick={{ fill: chartColours.axis, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis
            tick={{ fill: chartColours.axis, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={56}
            tickFormatter={(v: number) => `$${v}`}
          />
          <Tooltip formatter={(v) => [usd(Math.round(Number(v) * 100)), "Revenue so far"]} />
          <Area
            type="monotone"
            dataKey="total"
            stroke={chartColours.sales}
            strokeWidth={2.5}
            fill="url(#growthFill)"
            dot={{ r: 3.5, fill: chartColours.sales, strokeWidth: 0 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const METHOD_ICON: Record<string, LucideIcon> = {
  cash: Banknote,
  ecocash: Smartphone,
  card: CreditCard,
  bank_transfer: Landmark,
  other: Wallet,
};

const ringColour = (i: number) => chartColours.ring[i % chartColours.ring.length] ?? chartColours.sales;

/** How customers paid: a ring with the total in the middle and a legend with the amounts. */
export function PaymentRing({ mix, totalCents }: { readonly mix: readonly PaymentMix[]; readonly totalCents: number }) {
  const data = mix
    .filter((m) => m.amountCents > 0)
    .map((m) => ({ method: m.method, name: PAYMENT_METHOD_LABELS[m.method], value: m.amountCents }));
  return (
    <div className="flex flex-wrap items-center justify-center gap-6">
      <div className="relative h-48 w-48" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={62} outerRadius={92} paddingAngle={2} stroke="none" isAnimationActive={false}>
              {data.map((d, i) => (
                <Cell key={d.method} fill={ringColour(i)} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-semibold text-ink tabular-nums">{usd(totalCents)}</span>
          <span className="text-xs text-muted">taken</span>
        </div>
      </div>
      <ul className="space-y-3 text-sm">
        {data.map((d, i) => {
          const Icon = METHOD_ICON[d.method] ?? Wallet;
          return (
            <li key={d.method} className="flex min-w-44 items-center gap-3">
              <Icon aria-hidden="true" size={18} style={{ color: ringColour(i) }} />
              <span className="flex-1 text-ink">{d.name}</span>
              <span className="font-semibold text-ink tabular-nums">${formatCents(d.value)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * One dot per day, a week per row, darker on better days. Each dot names its
 * day and amount, so the shade is never the only way to read it.
 */
export function SellingDays({
  days,
}: {
  readonly days: readonly { readonly date: string; readonly revenueCents: number; readonly level: number }[];
}) {
  const first = days[0];
  const offset = first ? (new Date(`${first.date}T12:00:00Z`).getUTCDay() + 6) % 7 : 0;
  const cells: ({ date: string; revenueCents: number; level: number } | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...days,
  ];
  return (
    <div>
      <div className="grid grid-cols-7 gap-2 text-center text-xs font-semibold text-muted">
        {WEEKDAYS.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-7 gap-2">
        {cells.map((c, i) =>
          c ? (
            <span
              key={c.date}
              title={`${shortDay(c.date)}: ${c.revenueCents > 0 ? usd(c.revenueCents) : "no sales"}`}
              aria-label={`${shortDay(c.date)}: ${c.revenueCents > 0 ? usd(c.revenueCents) : "no sales"}`}
              role="img"
              className="mx-auto h-4 w-4 rounded-full"
              style={{ background: chartColours.heat[c.level] ?? chartColours.heat[0] }}
            />
          ) : (
            <span key={`pad-${i}`} />
          ),
        )}
      </div>
      <div className="mt-4 flex items-center justify-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-full" style={{ background: chartColours.heat[4] }} /> More sales
        </span>
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-full" style={{ background: chartColours.heat[1] }} /> Fewer
        </span>
        <span className="flex items-center gap-1">
          <span className="h-3 w-3 rounded-full" style={{ background: chartColours.heat[0] }} /> None
        </span>
      </div>
    </div>
  );
}
