import { PURCHASE_COLUMNS, formatRate, formatZar, toCsv } from "@sammys/core";
import { useMemo, useState } from "react";
import { Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader, Table, td, tdNum } from "../components/ui";
import { useTable } from "../lib/data";
import { download, showDate, todayInHarare, usd } from "../lib/format";
import type { Product, Purchase, PurchaseLine, Supplier } from "../lib/rows";
import { isLive, productName } from "../lib/rows";

const STATUS = { draft: "Draft", received: "Received", voided: "Voided" } as const;

/** Read-only in v1: purchases are entered on the phone, where the stock arrives. */
export function Purchases() {
  const purchases = useTable<Purchase>("purchases");
  const lines = useTable<PurchaseLine>("purchase_lines");
  const suppliers = useTable<Supplier>("suppliers");
  const products = useTable<Product>("products");
  const [open, setOpen] = useState<string | null>(null);

  const supplierName = useMemo(
    () => new Map((suppliers.data ?? []).map((s) => [s.id, s.name])),
    [suppliers.data],
  );
  const productById = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p])),
    [products.data],
  );
  const shown = (purchases.data ?? [])
    .filter(isLive)
    .sort((a, b) => (a.purchased_on < b.purchased_on ? 1 : -1));

  function exportCsv() {
    const byId = new Map(shown.map((p) => [p.id, p]));
    const rows = (lines.data ?? [])
      .filter((l) => isLive(l) && byId.has(l.purchase_id))
      .flatMap((l) => {
        const p = byId.get(l.purchase_id);
        if (!p) return [];
        const product = productById.get(l.product_id);
        return [
          {
            purchasedOn: p.purchased_on,
            supplier: p.supplier_id ? (supplierName.get(p.supplier_id) ?? null) : null,
            status: STATUS[p.status],
            zarPerUsdE4: p.zar_per_usd_e4,
            product: product ? productName(product) : "Unknown product",
            units: l.units,
            unitCostZarCents: l.unit_cost_zar_cents,
            allocatedExtraZarCents: l.allocated_extra_zar_cents,
            landedUnitCostUsdCents: l.landed_unit_cost_usd_cents,
          },
        ];
      })
      .sort((a, b) => (a.purchasedOn < b.purchasedOn ? -1 : 1));
    download(`purchases-${todayInHarare()}.csv`, toCsv(PURCHASE_COLUMNS, rows));
  }

  const error = purchases.error ?? lines.error ?? suppliers.error;
  return (
    <>
      <PageHeader
        title="Purchases"
        subtitle="Stock bought from suppliers. Purchases are entered on the phone or tablet."
        actions={
          <Button kind="secondary" onClick={exportCsv} disabled={shown.length === 0 || !lines.data}>
            Export CSV
          </Button>
        }
      />
      {error && <ErrorNote error={error} />}
      {!purchases.data && !error && <Loading what="Loading purchases" />}
      {purchases.data && shown.length === 0 && <Empty>No purchases yet.</Empty>}
      <div className="space-y-3">
        {shown.map((p) => {
          const its = (lines.data ?? []).filter((l) => l.purchase_id === p.id && isLive(l));
          return (
            <Card
              key={p.id}
              title={`${showDate(p.purchased_on)} · ${p.supplier_id ? (supplierName.get(p.supplier_id) ?? "Supplier") : "No supplier"}`}
              action={
                <span className="flex items-center gap-2">
                  <Badge tone={p.status === "voided" ? "danger" : p.status === "draft" ? "info" : "success"}>
                    {STATUS[p.status]}
                  </Badge>
                  <Button kind="quiet" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>
                    {open === p.id ? "Hide items" : `${its.length} items`}
                  </Button>
                </span>
              }
            >
              <p className="text-sm text-muted">
                Goods {formatZar(p.goods_total_zar_cents)} + extras {formatZar(p.extra_costs_zar_cents)} at R
                {formatRate(p.zar_per_usd_e4)} per US$
                {p.void_reason ? ` · voided: ${p.void_reason}` : ""}
              </p>
              {open === p.id && (
                <div className="mt-3">
                  <Table
                    head={[
                      { label: "Product" },
                      { label: "Units", numeric: true },
                      { label: "Cost each (ZAR)", numeric: true },
                      { label: "Landed each (USD)", numeric: true },
                    ]}
                  >
                    {its.map((l) => {
                      const product = productById.get(l.product_id);
                      return (
                        <tr key={l.id}>
                          <td className={td}>{product ? productName(product) : "Unknown product"}</td>
                          <td className={tdNum}>{l.units}</td>
                          <td className={tdNum}>{formatZar(l.unit_cost_zar_cents)}</td>
                          <td className={tdNum}>{usd(l.landed_unit_cost_usd_cents)}</td>
                        </tr>
                      );
                    })}
                  </Table>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
