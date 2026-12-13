import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp, Clock, type LucideIcon, PackageMinus, PackageX, PiggyBank, Receipt, Shirt, Wallet } from "lucide-react";
import { OVERRIDE_AUDIT_ACTIONS, formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { TakingsAreaChart, TenderBarChart } from "../components/DashboardCharts";
import { supabase } from "../lib/supabase";
import { useExplicitBranchId } from "../lib/useActiveStore";
import { sastDateOnly, sastDayBounds } from "../lib/sastDate";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

const TENDER_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  eft: "EFT",
  deposit_applied: "Deposit applied",
};

/** No display-name field exists anywhere for admin users (useAuth() only has
 * email/role) — a time-of-day greeting is warmer than "Dashboard" without
 * guessing a name from an email's local part. */
function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "numeric", hour12: false }).format(new Date()),
  );
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function formattedToday(): string {
  return new Date().toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Dashboard() {
  // Every figure below describes one shop's trading day. RLS already pins a
  // manager or cashier to their own branch, but an owner with a branch selected
  // was shown group-wide totals under that branch's name — the numbers and the
  // heading disagreeing, which is worse than either alone. `null` is the
  // owner's deliberate "All branches", where group totals are what is meant.
  const storeId = useExplicitBranchId();

  const { startIso, endIso } = sastDayBounds();
  const todayIso = startIso.slice(0, 10);

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayBounds = sastDayBounds(yesterday);

  const transactions = useQuery({
    queryKey: ["dashboard", "transactions", startIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("transactions")
        .select("id, type")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { id: string; type: string }[];
    },
  });

  const payments = useQuery({
    queryKey: ["dashboard", "payments", startIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("payments")
        .select("method, direction, amount_cents")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { method: string; direction: "in" | "out"; amount_cents: number }[];
    },
  });

  /** The one place this migration touches "data fetching" — powering the
   * trend badges point 3 asks for needs a same-shape comparison to diff
   * against, which didn't exist before. A new read, never a schema change
   * or an existing query's meaning changing; flagged in the migration plan
   * before this slice started. Only added for figures with a natural daily
   * comparison (takings, transaction count) — not invented for running
   * balances like deposits held or low stock, which aren't a per-day flow. */
  const yesterdayFigures = useQuery({
    queryKey: ["dashboard", "yesterday", yesterdayBounds.startIso, storeId],
    queryFn: async () => {
      const [paymentsResult, transactionsResult] = await Promise.all([
        (() => {
          const q = supabase.from("payments").select("amount_cents, direction").gte("occurred_at", yesterdayBounds.startIso).lt("occurred_at", yesterdayBounds.endIso);
          return storeId === null ? q : q.eq("store_id", storeId);
        })(),
        (() => {
          const q = supabase.from("transactions").select("id, type").gte("occurred_at", yesterdayBounds.startIso).lt("occurred_at", yesterdayBounds.endIso);
          return storeId === null ? q : q.eq("store_id", storeId);
        })(),
      ]);
      if (paymentsResult.error) throw paymentsResult.error;
      if (transactionsResult.error) throw transactionsResult.error;
      const takingsCents = paymentsResult.data.reduce(
        (sum, p) => sum + (p.direction === "in" ? p.amount_cents : -p.amount_cents),
        0,
      );
      const transactionCount = transactionsResult.data.filter(
        (t) => t.type === "sale" || t.type === "hire" || t.type === "mixed",
      ).length;
      return { takingsCents, transactionCount };
    },
  });

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return d;
  });

  const trend = useQuery({
    queryKey: ["dashboard", "trend7d", todayIso, storeId],
    queryFn: async () => {
      const rangeStart = sastDayBounds(last7Days[0]).startIso;
      const rangeEnd = sastDayBounds(last7Days[6]).endIso;
      let query = supabase
        .from("payments")
        .select("amount_cents, direction, occurred_at")
        .gte("occurred_at", rangeStart)
        .lt("occurred_at", rangeEnd);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      const byDay = new Map<string, number>(last7Days.map((d) => [sastDateOnly(d), 0]));
      for (const p of data as { amount_cents: number; direction: "in" | "out"; occurred_at: string }[]) {
        const key = sastDateOnly(new Date(p.occurred_at));
        if (!byDay.has(key)) continue;
        const signed = p.direction === "in" ? p.amount_cents : -p.amount_cents;
        byDay.set(key, (byDay.get(key) ?? 0) + signed);
      }
      return last7Days.map((d) => byDay.get(sastDateOnly(d)) ?? 0);
    },
  });

  const openHires = useQuery({
    queryKey: ["dashboard", "open_hires", storeId],
    queryFn: async () => {
      let query = supabase
        .from("hire_agreements")
        .select("due_date")
        .not("status", "in", "(returned,written_off)");
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { due_date: string }[];
    },
  });

  const depositBalances = useQuery({
    queryKey: ["dashboard", "deposit_balances", storeId],
    queryFn: async () => {
      let query = supabase.from("deposit_balances").select("balance_cents");
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { balance_cents: number }[];
    },
  });

  const stock = useQuery({
    queryKey: ["dashboard", "stock", storeId],
    queryFn: async () => {
      // product_variants is the shared catalogue; the embedded stock_levels is
      // per-branch, so this filters the embedded side, not the variant.
      let query = supabase
        .from("product_variants")
        .select("id, reorder_point, stock_levels(qty_available)")
        .eq("is_active", true);
      if (storeId !== null) query = query.eq("stock_levels.store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as { id: string; reorder_point: number; stock_levels: { qty_available: number }[] }[];
    },
  });

  const shiftsToday = useQuery({
    queryKey: ["dashboard", "shifts", startIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("shifts")
        .select("id, variance_cents")
        .eq("status", "closed")
        .gte("closed_at", startIso)
        .lt("closed_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { id: string; variance_cents: number }[];
    },
  });

  /** Only genuine overrides — `audit_log` also carries routine order-status
   * changes and no-sales, and `void_sale` is already counted from
   * `transactions`. See OVERRIDE_AUDIT_ACTIONS for why each is in or out. */
  const auditLogToday = useQuery({
    queryKey: ["dashboard", "audit_log", startIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("audit_log")
        .select("id", { count: "exact", head: true })
        .in("action", [...OVERRIDE_AUDIT_ACTIONS])
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { count, error } = await query;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const loading =
    transactions.isPending ||
    payments.isPending ||
    trend.isPending ||
    yesterdayFigures.isPending ||
    openHires.isPending ||
    depositBalances.isPending ||
    stock.isPending ||
    shiftsToday.isPending ||
    auditLogToday.isPending;

  const anyError =
    transactions.isError ||
    payments.isError ||
    trend.isError ||
    yesterdayFigures.isError ||
    openHires.isError ||
    depositBalances.isError ||
    stock.isError ||
    shiftsToday.isError ||
    auditLogToday.isError;

  const headerProps = {
    title: greeting(),
    description: `${formattedToday()} · No seeded data — a quiet day is a real zero, not a bug.`,
  };

  if (anyError) {
    return (
      <div>
        <PageHeader {...headerProps} />
        <p className="rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          Could not load one or more dashboard figures. Check your connection and reload.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div>
        <PageHeader {...headerProps} />
        <DashboardSkeleton />
      </div>
    );
  }

  const txnRows = transactions.data ?? [];
  const transactionCount = txnRows.filter((t) => t.type === "sale" || t.type === "hire" || t.type === "mixed").length;
  const voidCount = txnRows.filter((t) => t.type === "void").length;

  const paymentRows = payments.data ?? [];
  const takingsCents = paymentRows.reduce((sum, p) => sum + (p.direction === "in" ? p.amount_cents : -p.amount_cents), 0);
  const tenderMix = new Map<string, number>();
  for (const p of paymentRows) {
    const signed = p.direction === "in" ? p.amount_cents : -p.amount_cents;
    tenderMix.set(p.method, (tenderMix.get(p.method) ?? 0) + signed);
  }
  /** Equal to takings by construction — shown so the mix visibly reconciles to
   * the hero figure rather than leaving the reader to add up the bars. */
  const tenderTotalCents = [...tenderMix.values()].reduce((sum, cents) => sum + cents, 0);

  const hireRows = openHires.data ?? [];
  const overdueHires = hireRows.filter((h) => h.due_date < todayIso).length;
  const activeHires = hireRows.length - overdueHires;

  const depositsHeldCents = (depositBalances.data ?? []).reduce((sum, b) => sum + Math.max(0, b.balance_cents), 0);

  const stockRows = stock.data ?? [];

  // Out of stock and low stock are different problems and were being reported
  // as one. "Low stock" counted anything at or below its reorder point, which
  // includes everything at zero — so an empty catalogue read "Low stock: 11"
  // when the truth was that the shop could not sell a single item. A variant
  // with 2 left and one with none also looked identical.
  //
  // Splitting them costs nothing (both figures are already in hand) and is the
  // difference between "reorder a few things" and "you cannot trade".
  // Summed, not `[0]` — with no branch chosen these are group figures, and
  // with one chosen the query above has already left a single row.
  const availableOf = (v: { stock_levels: { qty_available: number }[] }): number =>
    v.stock_levels.reduce((sum, level) => sum + level.qty_available, 0);
  const outOfStockCount = stockRows.filter((v) => availableOf(v) <= 0).length;
  const lowStockCount = stockRows.filter((v) => {
    const available = availableOf(v);
    return available > 0 && available <= v.reorder_point;
  }).length;
  const oversellCount = stockRows.filter((v) => availableOf(v) < 0).length;

  const varianceCount = (shiftsToday.data ?? []).filter((s) => s.variance_cents !== 0).length;
  const overrideCount = auditLogToday.data ?? 0;
  const exceptionsCount = oversellCount + varianceCount + voidCount + overrideCount;

  const hasAnyData = txnRows.length > 0 || paymentRows.length > 0 || hireRows.length > 0;

  return (
    <div>
      <PageHeader {...headerProps} />

      {!hasAnyData && (
        <EmptyState
          title="No activity yet today"
          description="Takings, tender mix and transaction count populate the moment the first sale, hire or payment is recorded."
        />
      )}

      <Tile
        icon={Wallet}
        label="Today's takings"
        value={formatZar(takingsCents)}
        current={takingsCents}
        previous={yesterdayFigures.data?.takingsCents}
        hero
      >
        <div className="mt-md">
          <TakingsAreaChart points={trend.data ?? []} height={88} />
          <p className="mt-xs text-xs uppercase tracking-wide text-muted-foreground">Last 7 days</p>
        </div>
      </Tile>

      <div className="mt-md grid grid-cols-2 gap-md sm:grid-cols-3">
        <Tile
          icon={Receipt}
          label="Transactions today"
          value={String(transactionCount)}
          current={transactionCount}
          previous={yesterdayFigures.data?.transactionCount}
        />
        <Tile icon={Shirt} label="Active hires" value={String(activeHires)} accent="info" />
        <Tile icon={Clock} label="Overdue hires" value={String(overdueHires)} accent="info" tone={overdueHires > 0 ? "danger" : undefined} />
        {/* Gold, like `deposit_applied` in the tender mix: a deposit is money
            held on someone else's behalf, not takings. */}
        <Tile icon={PiggyBank} label="Deposits held" value={formatZar(depositsHeldCents)} accent="gold" />
        {/* Out of stock is the harder failure — it is danger-toned because it
            means those items cannot be sold at all, not merely that they need
            reordering soon. */}
        <Tile icon={PackageX} label="Out of stock" value={String(outOfStockCount)} tone={outOfStockCount > 0 ? "danger" : undefined} />
        <Tile icon={PackageMinus} label="Low stock" value={String(lowStockCount)} tone={lowStockCount > 0 ? "warning" : undefined} />
        <Tile
          icon={AlertTriangle}
          label="Exceptions today"
          value={String(exceptionsCount)}
          tone={exceptionsCount > 0 ? "danger" : undefined}
          to="/reports/exceptions"
        />
      </div>

      {exceptionsCount > 0 && (
        <Link
          to="/reports/exceptions"
          className="mt-md flex items-start gap-sm rounded-lg border border-danger-border bg-danger-bg p-md transition-colors hover:bg-danger-border/40"
        >
          <AlertTriangle size={18} className="mt-[2px] shrink-0 text-danger-fg" />
          <p className="flex-1 text-sm text-danger-fg">
            {oversellCount > 0 && `${oversellCount} variant${oversellCount === 1 ? "" : "s"} oversold. `}
            {varianceCount > 0 && `${varianceCount} shift close${varianceCount === 1 ? "" : "s"} with a cash variance today. `}
            {voidCount > 0 && `${voidCount} void${voidCount === 1 ? "" : "s"} today. `}
            {overrideCount > 0 && `${overrideCount} manager override${overrideCount === 1 ? "" : "s"} today.`}
          </p>
          <span className="flex shrink-0 items-center gap-xs whitespace-nowrap text-sm font-medium text-danger-fg">
            Review
            <ArrowRight size={14} />
          </span>
        </Link>
      )}

      {tenderMix.size > 0 && (
        <div className="mt-xl">
          <div className="mb-sm flex flex-wrap items-baseline justify-between gap-x-md gap-y-xs">
            <h2 className="text-sm font-semibold text-foreground">Tender mix today</h2>
            <p className="text-sm text-muted-foreground">
              <span className="tabular-nums text-foreground">{formatZar(tenderTotalCents)}</span> across{" "}
              {tenderMix.size} method{tenderMix.size === 1 ? "" : "s"}
            </p>
          </div>
          <Card>
            <CardContent className="p-lg">
              <TenderBarChart
                items={[...tenderMix.entries()].map(([method, cents]) => ({
                  method,
                  label: TENDER_LABEL[method] ?? method,
                  value: cents,
                }))}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

/** ↑/↓ + percentage vs. yesterday — omitted entirely when there's no
 * meaningful change (both zero) or no comparison data yet, rather than
 * showing a misleading 0%/∞% badge. */
function TrendBadge({ current, previous }: { readonly current: number; readonly previous: number | undefined }) {
  if (previous === undefined) return null;
  if (current === previous) return null;
  if (previous === 0) {
    return (
      <Badge variant="success" className="gap-xs">
        <ArrowUp size={12} />
        New
      </Badge>
    );
  }
  const pct = Math.round(((current - previous) / Math.abs(previous)) * 100);
  const up = pct >= 0;
  return (
    <Badge variant={up ? "success" : "destructive"} className="gap-xs">
      {up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
      {Math.abs(pct)}%
    </Badge>
  );
}

function Tile({
  icon: Icon,
  label,
  value,
  tone,
  accent = "navy",
  to,
  current,
  previous,
  hero = false,
  children,
}: {
  readonly icon: LucideIcon;
  readonly label: string;
  readonly value: string;
  readonly tone?: "warning" | "danger" | undefined;
  /** Resting colour of the icon chip, so six tiles don't read as one block of
   * navy. Purely a category cue — `tone` still overrides it when a figure needs
   * attention, and colour is never the only signal (every tile is labelled). */
  readonly accent?: "navy" | "gold" | "info";
  /** Makes the whole tile a link to where the figure can be acted on — a count
   * that raises an alarm should lead somewhere, not leave the reader to find
   * the report by hand. */
  readonly to?: string;
  /** Present together, a trend badge is shown; omitted, none is (see TrendBadge). */
  readonly current?: number;
  readonly previous?: number | undefined;
  /** The one tile with a chart gets more room to show it — the dashboard's
   * actual point of most interest, not an equal box among seven. */
  readonly hero?: boolean;
  readonly children?: React.ReactNode;
}) {
  const ACCENT_CLASS = {
    navy: "bg-navy-50 text-navy-600",
    gold: "bg-gold-50 text-gold-700",
    info: "bg-info-bg text-info-fg",
  } as const;

  const valueClass = tone === "danger" ? "text-danger-fg" : tone === "warning" ? "text-warning-fg" : "text-foreground";
  const badgeClass =
    tone === "danger"
      ? "bg-danger-bg text-danger-fg"
      : tone === "warning"
        ? "bg-warning-bg text-warning-fg"
        : ACCENT_CLASS[accent];

  const card = (
    <Card
      className={`${hero ? "bg-gradient-to-br from-navy-50 to-card p-xl" : "p-lg"} ${to ? "h-full transition-shadow hover:shadow-md" : ""}`}
    >
      <div className="flex items-center justify-between gap-sm">
        <p className={`uppercase tracking-wide text-muted-foreground ${hero ? "text-sm" : "text-xs"}`}>{label}</p>
        <span className={`flex shrink-0 items-center justify-center rounded-full ${hero ? "p-sm" : "p-xs"} ${badgeClass}`}>
          <Icon size={hero ? 20 : 16} />
        </span>
      </div>
      <div className="mt-xs flex flex-wrap items-baseline gap-sm">
        <p className={`font-bold tabular-nums ${valueClass} ${hero ? "text-4xl" : "text-2xl"}`}>{value}</p>
        {current !== undefined && <TrendBadge current={current} previous={previous} />}
      </div>
      {children}
    </Card>
  );

  return to ? (
    <Link to={to} className="block">
      {card}
    </Link>
  ) : (
    card
  );
}

function DashboardSkeleton() {
  return (
    <>
      <Skeleton className="h-56 rounded-lg" />
      <div className="mt-md grid grid-cols-2 gap-md sm:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-24 rounded-lg" />
        ))}
      </div>
    </>
  );
}
