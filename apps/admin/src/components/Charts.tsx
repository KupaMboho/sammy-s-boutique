import { PAYMENT_METHOD_LABELS, type DayPoint, type PaymentMix } from "@sammys/core";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { usd } from "../lib/format";
import { chartColours } from "../lib/theme";

const dayLabel = (date: string) => date.slice(8, 10) + "/" + date.slice(5, 7);

/** Revenue (and profit, for roles that may see costs) per day. */
export function TrendChart({
  daily,
  showProfit,
}: {
  readonly daily: readonly DayPoint[];
  readonly showProfit: boolean;
}) {
  const data = daily.map((d) => ({
    date: dayLabel(d.date),
    revenue: d.revenueCents / 100,
    profit: d.profitCents / 100,
  }));
  return (
    <div className="h-64" role="img" aria-label="Sales per day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={chartColours.grid} />
          <XAxis dataKey="date" tick={{ fill: chartColours.axis, fontSize: 12 }} />
          <YAxis tick={{ fill: chartColours.axis, fontSize: 12 }} width={48} />
          <Tooltip formatter={(v) => usd(Math.round(Number(v) * 100))} />
          <Legend />
          <Bar dataKey="revenue" name="Sales" fill={chartColours.sales} radius={[4, 4, 0, 0]} />
          {showProfit && (
            <Bar dataKey="profit" name="Gross profit" fill={chartColours.profit} radius={[4, 4, 0, 0]} />
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** How customers paid. The list beside the chart carries the numbers (colour is never the only signal). */
export function PaymentMixChart({ mix }: { readonly mix: readonly PaymentMix[] }) {
  const data = mix
    .filter((m) => m.amountCents > 0)
    .map((m) => ({ name: PAYMENT_METHOD_LABELS[m.method], value: m.amountCents }));
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="h-40 w-40" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={36} outerRadius={70}>
              {data.map((d, i) => (
                <Cell key={d.name} fill={mixColour(i)} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="space-y-1 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-3 rounded-sm"
              style={{ background: mixColour(i) }}
            />
            <span className="text-ink">{d.name}</span>
            <span className="tabular-nums text-muted">{usd(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function mixColour(i: number): string {
  return chartColours.mix[i % chartColours.mix.length] ?? chartColours.sales;
}
