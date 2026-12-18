import {
  type CategoryKey,
  type PeriodKind,
  type Report,
  addCents,
  addDays,
  buildReport,
  can,
  changeBp,
  formatPercentBp,
  formatPeriod,
  isCategoryKey,
  isLowStock,
  lowStockLevel,
  makePeriod,
  outstandingFromRows,
  previousPeriod,
  reportInputFromRows,
  runningRevenue,
  stockByProduct,
  stockFor,
} from "@sammys/core";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  Brush,
  ClipboardCheck,
  DollarSign,
  Droplet,
  FlaskConical,
  Gem,
  Hand,
  HandCoins,
  type LucideIcon,
  Package,
  Palette,
  Percent,
  Receipt,
  RotateCcw,
  Scissors,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { useMemo, useState } from "react";
import { GrowthChart, PaymentRing, SellingDays } from "../components/Charts";
import { PeriodPicker, usePeriod } from "../components/PeriodPicker";
import { Card, Change, Empty, ErrorNote, Kpi, Loading } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useBusinessRows, useTable } from "../lib/data";
import { todayInHarare, usd } from "../lib/format";
import { type Category, type Product, type Settings, isLive } from "../lib/rows";

const CATEGORY_ICON: Record<CategoryKey, LucideIcon> = {
  gels: Droplet,
  prep_bonding: FlaskConical,
  acrylic: Palette,
  tools: Scissors,
  files_brushes: Brush,
  tips: Hand,
  nail_art: Sparkles,
  other: Package,
};

/** How many days of dots the selling-days card shows: five weeks. */
const SELLING_DAYS = 35;

export function Dashboard() {
  const { membership, factorId } = useAuth();
  const [kind, setKind] = useState<PeriodKind>("month");
  const period = usePeriod(kind);
  const { rows, isLoading, error } = useBusinessRows();
  const settings = useTable<Settings>("settings");
  const products = useTable<Product>("products");
  const categories = useTable<Category>("categories");
  const showCosts = can(membership?.role, "view_costs");
  const shop = settings.data?.find(isLive);
  const today = todayInHarare();

  const view = useMemo(() => {
    if (!rows) return null;
    const report = buildReport(reportInputFromRows(rows, period), period);
    const prevPeriod = previousPeriod(period);
    const prev = buildReport(reportInputFromRows(rows, prevPeriod), prevPeriod);
    // A single day has no line to draw: show the last week instead.
    const trendPeriod = period.from === period.to ? makePeriod(addDays(today, -6), today) : period;
    const trend =
      trendPeriod === period
        ? report
        : buildReport(reportInputFromRows(rows, trendPeriod), trendPeriod);
    const daysPeriod = makePeriod(addDays(today, -(SELLING_DAYS - 1)), today);
    const daysReport = buildReport(reportInputFromRows(rows, daysPeriod), daysPeriod);
    return {
      report,
      prev,
      prevPeriod,
      trend,
      trendPeriod,
      daysReport,
      owed: outstandingFromRows(rows),
    };
  }, [rows, period, today]);

  const lowStock = useMemo(() => {
    if (!rows || !products.data) return 0;
    const stock = stockByProduct(rows.movements);
    const shopDefault = shop?.low_stock_default ?? 3;
    return products.data.filter(
      (p) =>
        isLive(p) &&
        p.is_active === 1 &&
        isLowStock(stockFor(stock, p.id).available, lowStockLevel(p.reorder_level, shopDefault)),
    ).length;
  }, [rows, products.data, shop]);
  const toConfirm = (products.data ?? []).filter((p) => isLive(p) && p.needs_review === 1).length;

  const iconFor = useMemo(() => {
    const keyById = new Map((categories.data ?? []).map((c) => [c.id, c.key]));
    const catByProduct = new Map((products.data ?? []).map((p) => [p.id, p.category_id]));
    return (productId: string): LucideIcon => {
      const categoryId = catByProduct.get(productId);
      const key = categoryId ? keyById.get(categoryId) : undefined;
      return key && isCategoryKey(key) ? CATEGORY_ICON[key] : Gem;
    };
  }, [categories.data, products.data]);

  const vsLabel =
    kind === "today"
      ? "vs yesterday"
      : kind === "week"
        ? "vs last week"
        : "vs same days last month";

  return (
    <>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-display text-2xl text-ink">Welcome back,</p>
          <h1 className="font-display text-4xl font-semibold text-ink sm:text-5xl">
            {shop?.business_name ?? "Sammy's Boutique"}
          </h1>
          <p className="mt-2 text-sm text-muted">
            Here's how the boutique is doing. Sales made offline show after the phone backs up.
          </p>
        </div>
        <PeriodPicker value={kind} onChange={setKind} />
      </header>

      {membership?.role === "owner" && !factorId && (
        <p className="mb-6 rounded-2xl bg-info-bg p-4 text-sm text-info-fg">
          Protect the business account: turn on two-step sign-in under{" "}
          <Link to="/account" className="font-semibold underline">
            My sign-in
          </Link>
          . A stolen password then isn&apos;t enough to get in. Update the phone app to 0.1.2 or
          newer first.
        </p>
      )}
      {error && <ErrorNote error={error} />}
      {isLoading && <Loading what="Loading the business" />}
      {view && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi
              icon={DollarSign}
              label="Revenue"
              value={usd(view.report.revenueCents)}
              change={changeBp(view.report.revenueCents, view.prev.revenueCents)}
              note={vsLabel}
            />
            <Kpi
              icon={ShoppingBag}
              label="Sales"
              value={String(view.report.salesCount)}
              change={changeBp(view.report.salesCount, view.prev.salesCount)}
              note={vsLabel}
            />
            {showCosts ? (
              <>
                <Kpi
                  icon={TrendingUp}
                  label="Gross profit"
                  value={usd(view.report.grossProfitCents)}
                  change={changeBp(view.report.grossProfitCents, view.prev.grossProfitCents)}
                  note={vsLabel}
                />
                <Kpi
                  icon={Percent}
                  label="Margin"
                  value={
                    view.report.marginBp === null ? "—" : formatPercentBp(view.report.marginBp)
                  }
                  note={
                    view.prev.marginBp === null
                      ? "nothing to compare yet"
                      : `was ${formatPercentBp(view.prev.marginBp)}`
                  }
                />
              </>
            ) : (
              <>
                <Kpi
                  icon={Receipt}
                  label="Average sale"
                  value={usd(view.report.averageSaleCents)}
                  change={changeBp(view.report.averageSaleCents, view.prev.averageSaleCents)}
                  note={vsLabel}
                />
                <Kpi
                  icon={RotateCcw}
                  label="Refunds"
                  value={usd(view.report.refundsCents)}
                  note={vsLabel}
                />
              </>
            )}
            <Kpi
              icon={HandCoins}
              label="Owed to you"
              value={usd(view.owed.creditCents + view.owed.laybyCents)}
              note={`${usd(view.owed.creditCents)} credit · ${usd(view.owed.laybyCents)} lay-bys`}
            />
          </div>

          {showCosts && view.report.estimatedCostUnits + view.report.unknownCostUnits > 0 && (
            <p className="flex items-center gap-2 rounded-2xl bg-warning-bg p-3 text-sm text-warning-fg">
              <AlertTriangle aria-hidden="true" size={18} />
              Profit is an estimate: {view.report.estimatedCostUnits} units used the supplier list
              cost and {view.report.unknownCostUnits} had no cost yet.
            </p>
          )}

          <div className="grid gap-6 xl:grid-cols-12">
            <Card
              title="Revenue growth"
              className="xl:col-span-5"
              action={
                <div className="text-right">
                  <p className="text-2xl font-semibold text-ink tabular-nums">
                    {usd(view.trend.revenueCents)}
                  </p>
                  <p className="text-xs text-muted">{formatPeriod(view.trendPeriod)}</p>
                </div>
              }
            >
              {view.trend.salesCount === 0 && view.trend.revenueCents === 0 ? (
                <Empty>No sales in this period yet.</Empty>
              ) : (
                <GrowthChart points={runningRevenue(view.trend.daily)} />
              )}
              <GrowthPill report={view.report} prev={view.prev} kind={kind} />
            </Card>

            <Card title="How customers paid" className="xl:col-span-4">
              {view.report.paymentMix.every((m) => m.amountCents <= 0) ? (
                <Empty>No payments in this period.</Empty>
              ) : (
                <PaymentRing
                  mix={view.report.paymentMix}
                  totalCents={addCents(
                    ...view.report.paymentMix.map((m) => Math.max(0, m.amountCents)),
                  )}
                />
              )}
            </Card>

            <section className="flex flex-col justify-center rounded-2xl bg-gradient-to-br from-blush to-page p-6 shadow-card xl:col-span-3">
              <span aria-hidden="true" className="font-display text-5xl leading-none text-primary">
                “
              </span>
              <p className="mt-2 font-display text-xl leading-snug text-ink">
                {shop?.tagline || shop?.business_name || "Sammy's Boutique"}
              </p>
              {shop?.receipt_footer && (
                <>
                  <hr className="my-4 w-16 border-line-strong" />
                  <p className="font-display text-sm text-ink italic">{shop.receipt_footer}</p>
                </>
              )}
              {!shop?.tagline && can(membership?.role, "manage_settings") && (
                <Link to="/settings" className="mt-3 text-sm font-semibold text-on-primary-soft">
                  Add your tagline in Settings
                </Link>
              )}
            </section>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              title="Best sellers"
              action={
                can(membership?.role, "view_reports") ? (
                  <Link to="/reports" className="text-sm font-semibold text-primary">
                    View all
                  </Link>
                ) : undefined
              }
            >
              {view.report.bestByUnits.length === 0 ? (
                <Empty>Nothing sold yet.</Empty>
              ) : (
                <ol className="space-y-3">
                  {view.report.bestByUnits.slice(0, 4).map((p) => {
                    const Icon = iconFor(p.productId);
                    return (
                      <li key={p.productId} className="flex items-center gap-3">
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-badge text-badge-ink">
                          <Icon aria-hidden="true" size={22} strokeWidth={1.75} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-ink">
                            {p.name}
                          </span>
                          <span className="text-xs text-muted">{p.categoryName}</span>
                        </span>
                        <span className="text-right">
                          <span className="block text-sm font-semibold text-ink tabular-nums">
                            {p.units} sold
                          </span>
                          <span className="text-xs text-muted tabular-nums">
                            {usd(p.revenueCents)}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>

            <Card title="Selling days">
              <SellingDaysBody report={view.daysReport} />
            </Card>

            <Card title="Sales by category">
              <CategoryBars report={view.report} prev={view.prev} />
            </Card>
          </div>

          <section className="flex flex-col gap-4 rounded-2xl bg-side p-6 text-side-ink shadow-card lg:flex-row lg:items-center">
            <div className="flex items-center gap-4 lg:w-1/3">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-side-active">
                <Trophy aria-hidden="true" size={26} />
              </span>
              <div>
                <p className="font-display text-xl">
                  {view.report.salesCount === 0
                    ? "Ready when you are"
                    : `${view.report.salesCount} sales so far`}
                </p>
                <p className="text-sm text-side-muted">Here is what needs you next.</p>
              </div>
            </div>
            <div className="grid flex-1 gap-3 sm:grid-cols-3">
              <ActionLink
                to="/stock"
                icon={Package}
                title={`${lowStock} running low`}
                text="Plan the next order"
              />
              <ActionLink
                to="/customers"
                icon={HandCoins}
                title={`${usd(view.owed.creditCents + view.owed.laybyCents)} owed`}
                text="Follow up credit and lay-bys"
                show={can(membership?.role, "manage_customers")}
              />
              <ActionLink
                to="/products"
                icon={ClipboardCheck}
                title={`${toConfirm} to confirm`}
                text="Check prices and costs"
                show={can(membership?.role, "edit_products")}
              />
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function GrowthPill({
  report,
  prev,
  kind,
}: {
  readonly report: Report;
  readonly prev: Report;
  readonly kind: PeriodKind;
}) {
  const bp = changeBp(report.revenueCents, prev.revenueCents);
  const when =
    kind === "today" ? "on yesterday" : kind === "week" ? "on last week" : "on last month";
  return (
    <p className="mx-auto mt-3 flex w-fit items-center gap-2 rounded-full bg-page px-4 py-2 text-sm text-ink">
      {bp !== null && bp < 0 ? (
        <TrendingDown aria-hidden="true" size={16} className="text-down" />
      ) : (
        <TrendingUp aria-hidden="true" size={16} className="text-up" />
      )}
      {bp === null
        ? "Nothing to compare with yet"
        : `Revenue ${bp >= 0 ? "up" : "down"} ${(Math.abs(bp) / 100).toFixed(1)}% ${when}`}
    </p>
  );
}

function SellingDaysBody({ report }: { readonly report: Report }) {
  const best = Math.max(0, ...report.daily.map((d) => d.revenueCents));
  // Shade by share of the best day: a picture, not a figure (each dot names its amount).
  const days = report.daily.map((d) => ({
    date: d.date,
    revenueCents: d.revenueCents,
    level:
      d.revenueCents <= 0 || best === 0 ? 0 : Math.max(1, Math.ceil((4 * d.revenueCents) / best)),
  }));
  const sold = days.filter((d) => d.revenueCents > 0).length;
  return (
    <>
      <p className="mb-4 text-sm text-muted">
        You sold on {sold} of the last {days.length} days.
      </p>
      <SellingDays days={days} />
    </>
  );
}

function CategoryBars({ report, prev }: { readonly report: Report; readonly prev: Report }) {
  const rows = [...report.categories].sort((a, b) => b.revenueCents - a.revenueCents).slice(0, 6);
  if (rows.length === 0) return <Empty>Nothing sold in this period.</Empty>;
  const top = Math.max(1, ...rows.map((r) => r.revenueCents));
  const before = new Map(prev.categories.map((c) => [c.categoryName, c.revenueCents]));
  return (
    <ul className="space-y-4">
      {rows.map((c) => (
        <li key={c.categoryName}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-semibold text-ink">{c.categoryName}</span>
            <span className="flex items-baseline gap-2">
              <span className="text-ink tabular-nums">{usd(c.revenueCents)}</span>
              <Change bp={changeBp(c.revenueCents, before.get(c.categoryName) ?? 0)} />
            </span>
          </div>
          <div className="mt-1 h-2.5 rounded-full bg-page" aria-hidden="true">
            <div
              className="h-2.5 rounded-full bg-primary"
              style={{
                width: `${Math.max(4, Math.round((100 * Math.max(0, c.revenueCents)) / top))}%`,
              }}
            />
          </div>
          <p className="mt-1 text-xs text-muted">
            {c.units} {c.units === 1 ? "unit" : "units"}
          </p>
        </li>
      ))}
    </ul>
  );
}

function ActionLink({
  to,
  icon: Icon,
  title,
  text,
  show = true,
}: {
  readonly to: "/stock" | "/customers" | "/products";
  readonly icon: LucideIcon;
  readonly title: string;
  readonly text: string;
  readonly show?: boolean;
}) {
  if (!show) return null;
  return (
    <Link
      to={to}
      className="flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 hover:bg-side-raised"
    >
      <Icon aria-hidden="true" size={26} strokeWidth={1.5} className="shrink-0" />
      <span>
        <span className="block font-semibold">{title}</span>
        <span className="text-sm text-side-muted">{text}</span>
      </span>
    </Link>
  );
}
