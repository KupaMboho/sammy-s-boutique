import {
  PAYMENT_METHOD_LABELS,
  SALE_COLUMNS,
  SALE_STATUS_LABELS,
  type PeriodKind,
  type SaleStatus,
  countsAt,
  formatCents,
  harareDate,
  inPeriod,
  saleMoneyFromRows,
  toCsv,
} from "@sammys/core";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { PeriodPicker, usePeriod } from "../components/PeriodPicker";
import {
  Badge,
  Button,
  Empty,
  ErrorNote,
  Loading,
  PageHeader,
  Select,
  Table,
  TextInput,
  td,
  tdNum,
} from "../components/ui";
import { useTable } from "../lib/data";
import { download, showDateTime, usd } from "../lib/format";
import type { Customer, Payment, Refund, Sale } from "../lib/rows";
import { isLive } from "../lib/rows";

export const STATUS_TONE: Record<SaleStatus, "success" | "warning" | "danger" | "info" | "neutral"> = {
  completed: "success",
  open: "info",
  voided: "danger",
  refunded: "warning",
  partially_refunded: "warning",
  cancelled: "neutral",
};

const KIND_LABEL = { sale: "Sale", layby: "Lay-by", credit: "Credit" } as const;

/** "2026-12-14 10:30" in Harare time, the format the phone's export uses. */
function localStamp(iso: string): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Harare",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
  return `${harareDate(iso)} ${time}`;
}

export function Sales() {
  const [kind, setKind] = useState<PeriodKind>("week");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<SaleStatus | "all">("all");
  const period = usePeriod(kind);
  const sales = useTable<Sale>("sales");
  const payments = useTable<Payment>("payments");
  const refunds = useTable<Refund>("refunds");
  const customers = useTable<Customer>("customers");

  const names = useMemo(
    () => new Map((customers.data ?? []).map((c) => [c.id, c.name])),
    [customers.data],
  );
  const money = useMemo(
    () =>
      sales.data && payments.data && refunds.data
        ? saleMoneyFromRows({ sales: sales.data, payments: payments.data, refunds: refunds.data })
        : null,
    [sales.data, payments.data, refunds.data],
  );
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (sales.data ?? [])
      .filter(isLive)
      .filter((s) => inPeriod(countsAt(s), period))
      .filter((s) => status === "all" || s.status === status)
      .filter((s) => {
        if (!needle) return true;
        const customer = s.customer_id ? (names.get(s.customer_id) ?? "") : "";
        return s.receipt_no.toLowerCase().includes(needle) || customer.toLowerCase().includes(needle);
      })
      .sort((a, b) => (a.sold_at < b.sold_at ? 1 : -1));
  }, [sales.data, period, status, search, names]);

  function exportCsv() {
    if (!money) return;
    const csv = toCsv(
      SALE_COLUMNS,
      [...shown].reverse().map((s) => {
        const m = money.get(s.id);
        return {
          receiptNo: s.receipt_no,
          soldAt: localStamp(s.sold_at),
          status: SALE_STATUS_LABELS[s.status],
          customer: s.customer_id ? (names.get(s.customer_id) ?? null) : null,
          location: s.location_note,
          subtotalCents: s.subtotal_cents,
          discountCents: s.line_discount_cents + s.cart_discount_cents,
          totalCents: s.total_cents,
          refundedCents: m?.refundedCents ?? 0,
          payments: (m?.methods ?? [])
            .map((x) => `${PAYMENT_METHOD_LABELS[x.method]} ${formatCents(x.amountCents)}`)
            .join("; "),
        };
      }),
    );
    download(`sales-${period.from}-to-${period.to}.csv`, csv);
  }

  const error = sales.error ?? payments.error ?? refunds.error ?? customers.error;
  return (
    <>
      <PageHeader
        title="Sales"
        actions={
          <Button kind="secondary" onClick={exportCsv} disabled={!money || shown.length === 0}>
            Export CSV
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <PeriodPicker value={kind} onChange={setKind} />
        <TextInput
          aria-label="Search by receipt or customer"
          placeholder="Receipt or customer"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select
          aria-label="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value as SaleStatus | "all")}
          className="max-w-xs"
        >
          <option value="all">Every status</option>
          {Object.entries(SALE_STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      {error && <ErrorNote error={error} />}
      {!money && !error && <Loading what="Loading sales" />}
      {money &&
        (shown.length === 0 ? (
          <Empty>No sales match.</Empty>
        ) : (
          <Table
            head={[
              { label: "Receipt" },
              { label: "When" },
              { label: "Customer" },
              { label: "Type" },
              { label: "Status" },
              { label: "Total", numeric: true },
              { label: "Owed", numeric: true },
            ]}
          >
            {shown.map((s) => (
              <tr key={s.id} className="hover:bg-surface">
                <td className={td}>
                  <Link
                    to="/sales/$saleId"
                    params={{ saleId: s.id }}
                    className="font-semibold text-primary"
                  >
                    {s.receipt_no}
                  </Link>
                </td>
                <td className={td}>{showDateTime(s.sold_at)}</td>
                <td className={td}>{s.customer_id ? (names.get(s.customer_id) ?? "—") : "—"}</td>
                <td className={td}>{KIND_LABEL[s.kind]}</td>
                <td className={td}>
                  <Badge tone={STATUS_TONE[s.status]}>{SALE_STATUS_LABELS[s.status]}</Badge>
                </td>
                <td className={tdNum}>{usd(s.total_cents)}</td>
                <td className={tdNum}>{usd(money.get(s.id)?.balanceCents ?? 0)}</td>
              </tr>
            ))}
          </Table>
        ))}
    </>
  );
}
