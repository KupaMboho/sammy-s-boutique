import {
  ADJUSTMENT_KINDS,
  ADJUSTMENT_LABELS,
  type AdjustmentKind,
  STOCK_COLUMNS,
  can,
  isLowStock,
  lowStockLevel,
  multiplyCents,
  stockByProduct,
  stockFor,
  toCsv,
} from "@sammys/core";
import { type FormEvent, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Modal,
  PageHeader,
  Select,
  Table,
  TextInput,
  td,
  tdNum,
} from "../components/ui";
import { useAuth } from "../lib/auth";
import { useSave, useTable } from "../lib/data";
import { download, showDateTime, todayInHarare, usd } from "../lib/format";
import type { Category, Movement, Product, Settings, Staff } from "../lib/rows";
import { isLive, productName } from "../lib/rows";
import { adjustmentChange } from "../lib/stockWrites";

const MOVEMENT_LABELS: Record<string, string> = {
  opening: "Opening count",
  purchase: "Bought in",
  sale: "Sold",
  refund: "Returned",
  void: "Sale voided",
  layby_reserve: "Kept for lay-by",
  layby_release: "Lay-by released",
  purchase_void: "Purchase voided",
  ...ADJUSTMENT_LABELS,
};

export function Stock() {
  const { membership } = useAuth();
  const showCosts = can(membership?.role, "view_costs");
  const products = useTable<Product>("products");
  const movements = useTable<Movement>("stock_movements");
  const settings = useTable<Settings>("settings");
  const categories = useTable<Category>("categories");
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [open, setOpen] = useState<Product | null>(null);

  const stock = useMemo(() => stockByProduct(movements.data ?? []), [movements.data]);
  const categoryNames = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c.name])),
    [categories.data],
  );
  const shopDefault = settings.data?.find(isLive)?.low_stock_default ?? 3;
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (products.data ?? [])
      .filter((p) => isLive(p) && p.is_active === 1)
      .map((p) => {
        const s = stockFor(stock, p.id);
        return {
          p,
          s,
          low: isLowStock(s.available, lowStockLevel(p.reorder_level, shopDefault)),
          valueCents: s.avgCostCents === null || s.onHand <= 0 ? 0 : multiplyCents(s.avgCostCents, s.onHand),
        };
      })
      .filter((r) => !needle || productName(r.p).toLowerCase().includes(needle))
      .filter((r) => !lowOnly || r.low)
      .sort((a, b) => productName(a.p).localeCompare(productName(b.p)));
  }, [products.data, stock, search, lowOnly, shopDefault]);
  const totalValue = rows.reduce((sum, r) => sum + r.valueCents, 0);

  function exportCsv() {
    const csv = toCsv(
      STOCK_COLUMNS,
      rows.map((r) => ({
        product: r.p.name,
        variant: r.p.variant,
        category: r.p.category_id ? (categoryNames.get(r.p.category_id) ?? null) : null,
        onHand: r.s.onHand,
        // Roles that may not see costs get the file without them.
        avgCostCents: showCosts ? r.s.avgCostCents : null,
        sellPriceCents: r.p.sell_price_usd_cents,
        reorderLevel: r.p.reorder_level ?? shopDefault,
        needsReview: r.p.needs_review === 1,
      })),
    );
    download(`stock-${todayInHarare()}.csv`, csv);
  }

  const error = products.error ?? movements.error;
  return (
    <>
      <PageHeader
        title="Stock"
        subtitle={showCosts ? `Stock value at average cost: ${usd(totalValue)}` : "Counted from every sale, purchase and adjustment."}
        actions={
          <Button kind="secondary" onClick={exportCsv} disabled={rows.length === 0}>
            Export CSV
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <TextInput
          aria-label="Search stock"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <label className="flex min-h-12 items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-5 w-5" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
          Running low only
        </label>
      </div>
      {error && <ErrorNote error={error} />}
      {!products.data || !movements.data ? (
        !error && <Loading what="Counting stock" />
      ) : rows.length === 0 ? (
        <Empty>No products match.</Empty>
      ) : (
        <Table
          head={[
            { label: "Product" },
            { label: "On hand", numeric: true },
            { label: "Kept for lay-bys", numeric: true },
            { label: "Available", numeric: true },
            ...(showCosts ? [{ label: "Avg cost", numeric: true }, { label: "Value", numeric: true }] : []),
            { label: "" },
          ]}
        >
          {rows.map(({ p, s, low, valueCents }) => (
            <tr key={p.id} className="hover:bg-surface">
              <td className={td}>
                {productName(p)} {low && <Badge tone="warning">Low</Badge>}
                {s.onHand < 0 && <Badge tone="danger">Below zero: recount</Badge>}
              </td>
              <td className={tdNum}>{s.onHand}</td>
              <td className={tdNum}>{s.reserved}</td>
              <td className={tdNum}>{s.available}</td>
              {showCosts && (
                <>
                  <td className={tdNum}>{usd(s.avgCostCents)}</td>
                  <td className={tdNum}>{s.avgCostCents === null ? "—" : usd(valueCents)}</td>
                </>
              )}
              <td className={`${td} text-right`}>
                <Button kind="quiet" onClick={() => setOpen(p)}>
                  History & count
                </Button>
              </td>
            </tr>
          ))}
        </Table>
      )}
      {open && movements.data && (
        <StockDialog product={open} movements={movements.data} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function StockDialog({
  product,
  movements,
  onClose,
}: {
  readonly product: Product;
  readonly movements: readonly Movement[];
  readonly onClose: () => void;
}) {
  const staff = useTable<Staff>("staff");
  const [kind, setKind] = useState<AdjustmentKind>("adjust_count");
  const [entered, setEntered] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const save = useSave((input: { kind: AdjustmentKind; entered: number; note: string }, ctx) => [
    adjustmentChange(ctx, product.id, movements, input),
  ]);
  const history = movements
    .filter((m) => m.product_id === product.id && isLive(m))
    .sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))
    .slice(0, 50);
  const names = new Map((staff.data ?? []).map((s) => [s.id, s.name]));
  const onHand = stockFor(stockByProduct(movements), product.id).onHand;

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = entered.trim();
    if (!/^\d+$/.test(value)) {
      setFormError("Enter a whole number.");
      return;
    }
    setFormError(null);
    save.mutate(
      { kind, entered: Number(value), note },
      {
        onSuccess: () => {
          setEntered("");
          setNote("");
        },
      },
    );
  }

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={productName(product)} description={`On hand now: ${onHand}`}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3">
        <Field label="What happened">
          <Select value={kind} onChange={(e) => setKind(e.target.value as AdjustmentKind)}>
            {ADJUSTMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {ADJUSTMENT_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={kind === "adjust_count" ? "Number counted" : "How many"}>
          <TextInput inputMode="numeric" value={entered} onChange={(e) => setEntered(e.target.value)} />
        </Field>
        <Field label="Note (optional)">
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {(formError || save.error) && (
          <div className="sm:col-span-3">
            <ErrorNote error={save.error ?? new Error(formError ?? "")} />
          </div>
        )}
        {save.isSuccess && (
          <p role="status" className="rounded-lg bg-success-bg p-2 text-sm text-success-fg sm:col-span-3">
            Saved. The phone and tablet get it at their next sync.
          </p>
        )}
        <div className="flex justify-end sm:col-span-3">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Record"}
          </Button>
        </div>
      </form>
      <h3 className="mt-6 mb-2 text-sm font-semibold text-ink">Last 50 movements</h3>
      {history.length === 0 ? (
        <Empty>No movements yet.</Empty>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {history.map((m) => (
            <li key={m.id} className="flex justify-between gap-2 py-2">
              <span>
                <span className="text-ink">{MOVEMENT_LABELS[m.type] ?? m.type}</span>
                <span className="block text-xs text-muted">
                  {showDateTime(m.occurred_at)}
                  {m.staff_id && names.get(m.staff_id) ? ` · ${names.get(m.staff_id)}` : ""}
                  {m.reason ? ` · ${m.reason}` : ""}
                </span>
              </span>
              <span className="tabular-nums text-ink">{m.qty > 0 ? `+${m.qty}` : m.qty}</span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
