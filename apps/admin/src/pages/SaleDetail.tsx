import { PAYMENT_METHOD_LABELS, SALE_STATUS_LABELS, can, saleMoneyFromRows } from "@sammys/core";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { Badge, Card, Empty, ErrorNote, Loading, PageHeader, Table, td, tdNum } from "../components/ui";
import { useAuth } from "../lib/auth";
import { useTable } from "../lib/data";
import { showDate, showDateTime, usd } from "../lib/format";
import type { Customer, Payment, Refund, Sale, SaleLine, Staff } from "../lib/rows";
import { isLive } from "../lib/rows";
import { STATUS_TONE } from "./Sales";

const PAYMENT_KIND = { payment: "Payment", deposit: "Deposit", refund: "Money back" } as const;

export function SaleDetail({ saleId }: { readonly saleId: string }) {
  const { membership } = useAuth();
  const showCosts = can(membership?.role, "view_costs");
  const sales = useTable<Sale>("sales");
  const lines = useTable<SaleLine>("sale_lines");
  const payments = useTable<Payment>("payments");
  const refunds = useTable<Refund>("refunds");
  const customers = useTable<Customer>("customers");
  const staff = useTable<Staff>("staff");

  const sale = sales.data?.find((s) => s.id === saleId) ?? null;
  const money = useMemo(
    () =>
      sale && payments.data && refunds.data
        ? saleMoneyFromRows({ sales: [sale], payments: payments.data, refunds: refunds.data }).get(sale.id)
        : null,
    [sale, payments.data, refunds.data],
  );

  const error = sales.error ?? lines.error ?? payments.error ?? refunds.error;
  if (error) return <ErrorNote error={error} />;
  if (!sales.data || !lines.data || !payments.data || !refunds.data) return <Loading what="Loading the sale" />;
  if (!sale) return <Empty>That sale is not on the server. It may not have synced yet.</Empty>;

  const saleLines = lines.data.filter((l) => l.sale_id === sale.id && isLive(l));
  const salePayments = payments.data
    .filter((p) => p.sale_id === sale.id && isLive(p))
    .sort((a, b) => (a.paid_at < b.paid_at ? -1 : 1));
  const saleRefunds = refunds.data.filter((r) => r.sale_id === sale.id && isLive(r));
  const customer = customers.data?.find((c) => c.id === sale.customer_id);
  const who = staff.data?.find((s) => s.id === sale.staff_id);

  return (
    <>
      <Link to="/sales" className="text-sm font-semibold text-primary">
        ← Sales
      </Link>
      <PageHeader
        title={`Receipt ${sale.receipt_no}`}
        subtitle={`${showDateTime(sale.sold_at)} · ${who ? `by ${who.name}` : "staff not recorded"} · device ${sale.device_id}`}
        actions={<Badge tone={STATUS_TONE[sale.status]}>{SALE_STATUS_LABELS[sale.status]}</Badge>}
      />
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Card title="Customer">
            <p className="text-ink">{customer?.name ?? "Walk-in"}</p>
            {sale.location_note && <p className="text-sm text-muted">{sale.location_note}</p>}
            {sale.due_date && <p className="text-sm text-muted">Due {showDate(sale.due_date)}</p>}
          </Card>
          <Card title="Money">
            <dl className="space-y-1 text-sm">
              <Row label="Total" value={usd(sale.total_cents)} />
              <Row label="Paid" value={usd(money?.paidCents ?? 0)} />
              <Row label="Refunded" value={usd(money?.refundedCents ?? 0)} />
              <Row label="Still owed" value={usd(money?.balanceCents ?? 0)} />
            </dl>
          </Card>
          {sale.void_reason && (
            <Card title="Void reason">
              <p className="text-ink">{sale.void_reason}</p>
            </Card>
          )}
        </div>

        <Card title="Items">
          <Table
            head={[
              { label: "Item" },
              { label: "Qty", numeric: true },
              { label: "Price", numeric: true },
              { label: "Discount", numeric: true },
              { label: "Line total", numeric: true },
              ...(showCosts ? [{ label: "Cost each", numeric: true }] : []),
            ]}
          >
            {saleLines.map((l) => (
              <tr key={l.id}>
                <td className={td}>{l.product_name}</td>
                <td className={tdNum}>{l.qty}</td>
                <td className={tdNum}>{usd(l.unit_price_usd_cents)}</td>
                <td className={tdNum}>{usd(l.multibuy_discount_cents + l.line_discount_cents)}</td>
                <td className={tdNum}>{usd(l.line_total_cents)}</td>
                {showCosts && (
                  <td className={tdNum}>
                    {usd(l.unit_cost_usd_cents)}
                    {l.cost_source !== "average" && <span className="text-muted"> (estimate)</span>}
                  </td>
                )}
              </tr>
            ))}
          </Table>
          {sale.cart_discount_cents > 0 && (
            <p className="mt-2 text-sm text-muted">Discount on the whole sale: {usd(sale.cart_discount_cents)}</p>
          )}
        </Card>

        <Card title="Payments">
          {salePayments.length === 0 ? (
            <Empty>No payments.</Empty>
          ) : (
            <Table head={[{ label: "When" }, { label: "Kind" }, { label: "Method" }, { label: "Amount", numeric: true }]}>
              {salePayments.map((p) => (
                <tr key={p.id}>
                  <td className={td}>{showDateTime(p.paid_at)}</td>
                  <td className={td}>{PAYMENT_KIND[p.kind]}</td>
                  <td className={td}>
                    {PAYMENT_METHOD_LABELS[p.method]}
                    {p.reference && <span className="text-muted"> · {p.reference}</span>}
                  </td>
                  <td className={tdNum}>{usd(p.amount_cents)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        {saleRefunds.length > 0 && (
          <Card title="Refunds">
            <Table head={[{ label: "When" }, { label: "Reason" }, { label: "Amount", numeric: true }]}>
              {saleRefunds.map((r) => (
                <tr key={r.id}>
                  <td className={td}>{showDateTime(r.refunded_at)}</td>
                  <td className={td}>
                    {r.reason}
                    {r.restock === 1 && <span className="text-muted"> · back in stock</span>}
                  </td>
                  <td className={tdNum}>{usd(r.amount_cents)}</td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        <p className="text-sm text-muted">Voids and refunds are done on the phone or tablet.</p>
      </div>
    </>
  );
}

function Row({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular-nums text-ink">{value}</dd>
    </div>
  );
}
