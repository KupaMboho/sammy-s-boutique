import { Area, AreaChart, Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { formatZar } from "@sammys/core";
import { colour } from "@sammys/ui/tokens";

/**
 * Recharts renders SVG props, not classNames, so it needs literal colour values
 * rather than utility classes. Those come from @sammys/ui's tokens — the same
 * source Tailwind's palette is generated from — so no hex ever gets typed into
 * a component (CLAUDE.md). This replaced an earlier `hsl(var(--x))` approach:
 * the CSS-variable indirection bought nothing here (SVG can't use the Tailwind
 * class either way) and silently painted charts transparent whenever the base
 * layer failed to load, exactly as it did to the dialogs.
 */

/**
 * Tender methods are coloured by what they *are*, not by position, so a method
 * keeps its colour whether or not the others traded that day.
 *
 * Cash/card/EFT share a navy ramp because they're all takings. `deposit_applied`
 * is gold because it is not: a deposit is a liability being drawn down, never
 * revenue (CLAUDE.md), and reporting it as though it were the same kind of money
 * is the single most corrupting mistake available in this domain. The colour
 * carries that distinction — it isn't decoration.
 */
const TENDER_COLOUR: Record<string, string> = {
  cash: colour.navy[500],
  card: colour.navy[400],
  eft: colour.navy[300],
  deposit_applied: colour.gold[500],
};

export interface TenderSlice {
  /** Raw tender method, e.g. "cash" — keys the colour, so it stays stable. */
  readonly method: string;
  readonly label: string;
  readonly value: number;
}

export function TakingsAreaChart({ points, height = 64 }: { readonly points: readonly number[]; readonly height?: number }) {
  if (points.length < 2) return null;
  const data = points.map((value, index) => ({ index, value }));

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="takingsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={colour.navy[500]} stopOpacity={0.28} />
            <stop offset="100%" stopColor={colour.navy[500]} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="index" hide />
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Area
          type="monotone"
          dataKey="value"
          stroke={colour.navy[500]}
          strokeWidth={2}
          fill="url(#takingsFill)"
          dot={false}
          activeDot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function TenderBarChart({ items }: { readonly items: readonly TenderSlice[] }) {
  if (items.length === 0) return null;
  // Net tender can be negative (a refund day); the bar shows magnitude and the
  // label keeps the sign, so a refund still reads as a refund.
  const data = items.map((item) => ({ ...item, magnitude: Math.abs(item.value) }));

  return (
    <ResponsiveContainer width="100%" height={data.length * 52}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 116, bottom: 4, left: 0 }}>
        <XAxis type="number" hide domain={[0, "dataMax"]} />
        <YAxis
          type="category"
          dataKey="label"
          width={128}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 13, fill: colour.neutral[600] }}
        />
        <Bar
          dataKey="magnitude"
          radius={[0, 6, 6, 0]}
          barSize={24}
          // An unfilled track gives every row the same visual length, so a small
          // share reads as "a little of the whole" instead of a stray stub.
          background={{ fill: colour.neutral[100], radius: 6 }}
        >
          {data.map((slice) => (
            <Cell key={slice.method} fill={TENDER_COLOUR[slice.method] ?? colour.neutral[400]} />
          ))}
          <LabelList
            dataKey="value"
            position="right"
            offset={14}
            formatter={(value) => (typeof value === "number" ? formatZar(value) : "")}
            fill={colour.neutral[900]}
            fontSize={13}
            fontWeight={600}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
