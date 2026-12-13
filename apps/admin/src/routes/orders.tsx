import type { OrderType } from "@sammys/db";
import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  formatZar,
  invoiceDueDate,
  quotationValidUntil,
  outstandingBalanceCents,
  renderInvoiceHtml,
  renderQuotationHtml,
  usesStatusFlow,
} from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Pagination } from "../components/Pagination";
import { Modal } from "../components/Modal";
import { NewOrderModal } from "../components/NewOrderModal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useActiveStoreId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { printDocument } from "../lib/printDocument";
import { PAGE_SIZE, fetchPaged } from "../lib/paged";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/orders")({
  component: OrdersPage,
});

type OrderStatus =
  | "quoted"
  | "confirmed"
  | "in_production"
  | "ready"
  | "dispatched"
  | "collected"
  | "completed"
  | "cancelled";


const STATUS_ORDER: OrderStatus[] = [
  "quoted",
  "confirmed",
  "in_production",
  "ready",
  "dispatched",
  "collected",
  "completed",
  "cancelled",
];
const STATUS_LABEL: Record<OrderStatus, string> = {
  quoted: "Quoted",
  confirmed: "Confirmed",
  in_production: "In production",
  ready: "Ready",
  dispatched: "Dispatched",
  collected: "Collected",
  completed: "Completed",
  cancelled: "Cancelled",
};
const TYPE_LABEL: Record<OrderType, string> = {
  custom_manufacture: "Custom manufacture",
  courier_delivery: "Courier delivery",
  institution_bulk: "Institution bulk",
  lay_buy: "Lay-buy",
};
/** ready's next step is type-dependent (dispatched vs collected) — resolved at
 * render/mutation time from whether the order has a deliveries row, not listed here. */
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  quoted: "confirmed",
  confirmed: "in_production",
  in_production: "ready",
  dispatched: "completed",
  collected: "completed",
};

interface OrderLineRow {
  id: string;
  variant_id: string | null;
  description: string | null;
  qty: number;
  unit_price_cents: number;
  product_variants: { size: string | null; products: { name: string } | null } | null;
}

interface DeliveryRow {
  id: string;
  provider: string;
  fee_cents: number;
  destination_address: string;
  tracking_reference: string | null;
}

interface OrderRow {
  id: string;
  /** The branch that raised this order — whose letterhead the document carries. */
  store_id: string;
  reference: string;
  type: OrderType;
  status: OrderStatus;
  quote_total_cents: number;
  discount_cents: number;
  deposit_paid_cents: number;
  payment_terms_days: number | null;
  promised_date: string | null;
  customers: { full_name: string; phone: string } | null;
  institutions: { name: string } | null;
  order_lines: OrderLineRow[];
  deliveries: DeliveryRow[];
}

interface AccountPaymentRow {
  id: string;
  amount_cents: number;
  method: string;
  occurred_at: string;
}

function lineLabel(line: OrderLineRow): string {
  if (line.description) return line.description;
  const v = line.product_variants;
  return [v?.products?.name, v?.size].filter(Boolean).join(" — ") || "Unnamed item";
}

function formatDate(iso: string): string {
  return new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
  });
}

function OrdersPage() {
  const storeId = useActiveStoreId();
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [typeFilter, setTypeFilter] = useState<"all" | OrderType>("all");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    setPage(0);
  }, [statusFilter, typeFilter]);

  const orders = useQuery({
    queryKey: ["orders", statusFilter, typeFilter, page],
    queryFn: async () => {
      let query = supabase
        .from("orders")
        .select(
          "id, store_id, reference, type, status, quote_total_cents, discount_cents, deposit_paid_cents, payment_terms_days, promised_date, customers(full_name, phone), institutions(name), order_lines(id, variant_id, description, qty, unit_price_cents, product_variants(size, products(name))), deliveries(id, provider, fee_cents, destination_address, tracking_reference)",
          // Every order ever placed matches when the filter is "all", so the
          // read is bounded and the count tells the screen what it is missing.
          { count: "exact" },
        )
        .order("created_at", { ascending: false });
      if (statusFilter !== "all") query = query.eq("status", statusFilter);
      if (typeFilter !== "all") query = query.eq("type", typeFilter);
      return fetchPaged<OrderRow>(query, { page, pageSize: PAGE_SIZE });
    },
  });

  const advance = useMutation({
    mutationFn: async (order: OrderRow) => {
      if (!storeId) throw new Error("No store scope on this session");
      // Re-checked here, not only on the button. This writes stock movements,
      // and a stale page must not be able to take one gown out of stock twice.
      if (!usesStatusFlow(order.type)) {
        throw new Error(
          `${order.reference} is a lay-buy — it is collected at the till, which releases the stock hold and raises the sale.`,
        );
      }
      const next =
        order.status === "ready"
          ? order.deliveries.length > 0
            ? "dispatched"
            : "collected"
          : NEXT_STATUS[order.status];
      if (!next) throw new Error("No further status to advance to");

      // No DB transaction wraps this — a failure partway through leaves a real
      // partial state (some stock already moved, status not advanced). Not
      // rolled back (that needs a Postgres RPC function, out of scope here),
      // but the error message says so explicitly instead of hiding it behind
      // a generic string.
      let stockMovementsWritten = 0;
      if (next === "dispatched" || next === "collected") {
        const occurredAt = new Date().toISOString();
        for (const line of order.order_lines) {
          if (!line.variant_id) continue;
          const { error } = await supabase.from("stock_movements").insert({
            store_id: storeId,
            variant_id: line.variant_id,
            reason: "sold",
            qty_delta: -line.qty,
            source_table: "orders",
            source_id: order.id,
            occurred_at: occurredAt,
          });
          if (error) {
            throw new Error(
              (stockMovementsWritten > 0
                ? `Stock was partially updated (${stockMovementsWritten} item${stockMovementsWritten === 1 ? "" : "s"}) before this failed — `
                : "") + `order ${order.reference}'s status was NOT changed: ${error.message}`,
            );
          }
          stockMovementsWritten += 1;
        }
      }

      const { error } = await supabase.from("orders").update({ status: next }).eq("id", order.id);
      if (error) {
        throw new Error(
          (stockMovementsWritten > 0
            ? `Stock was updated (${stockMovementsWritten} item${stockMovementsWritten === 1 ? "" : "s"}) but `
            : "") + `order ${order.reference}'s status was NOT changed: ${error.message}`,
        );
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (error) => setNotice(errorMessage(error)),
  });

  const cancel = useMutation({
    mutationFn: async (order: OrderRow) => {
      // Cancelling a lay-buy has to release its stock hold, and this page
      // cannot do that — the till can, and does. Without the guard the gowns
      // stay reserved against an order that no longer exists.
      if (!usesStatusFlow(order.type)) {
        throw new Error(
          `${order.reference} is a lay-buy — cancel it at the till so the gowns go back into stock.`,
        );
      }
      const { error } = await supabase
        .from("orders")
        .update({ status: "cancelled" })
        .eq("id", order.id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["orders"] });
    },
    onError: (error) => setNotice(errorMessage(error)),
  });

  const grouped = useMemo(() => {
    const rows = orders.data?.rows ?? [];
    return STATUS_ORDER.map((status) => ({
      status,
      rows: rows.filter((r) => r.status === status),
    })).filter((g) => g.rows.length > 0);
  }, [orders.data]);

  const selectedOrder = orders.data?.rows.find((o) => o.id === selectedOrderId) ?? null;

  return (
    <div>
      <PageHeader
        title="Orders"
        description="Custom manufacture, courier delivery and institution bulk orders — status pipeline, deposits and balances."
        actions={<Button onClick={() => setCreating(true)}>New order</Button>}
      />

      {notice && (
        <p className="mb-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      <Card className="mb-lg flex flex-wrap items-end gap-md p-md">
        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="status"
          >
            Status
          </label>
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as "all" | OrderStatus)}
          >
            <SelectTrigger id="status" className="mt-xs w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {STATUS_ORDER.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="type"
          >
            Type
          </label>
          <Select
            value={typeFilter}
            onValueChange={(value) => setTypeFilter(value as "all" | OrderType)}
          >
            <SelectTrigger id="type" className="mt-xs w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {(Object.keys(TYPE_LABEL) as OrderType[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {TYPE_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      {orders.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {orders.isError && (
        <p className="text-sm text-danger-fg">
          {errorMessage(orders.error, "Failed to load orders")}
        </p>
      )}

      {orders.isSuccess && grouped.length === 0 && (
        <EmptyState
          title="No orders match these filters"
          description="Nothing is seeded here — this list only ever shows real orders taken at the counter."
        />
      )}

      {grouped.map((group) => (
        <div key={group.status} className="mb-lg">
          <h2 className="mb-sm text-sm font-semibold text-foreground">
            {STATUS_LABEL[group.status]}
          </h2>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Reference</th>
                  <th className="px-md py-sm">Type</th>
                  <th className="px-md py-sm">Customer / institution</th>
                  <th className="px-md py-sm text-right">Quote</th>
                  <th className="px-md py-sm text-right">Balance due</th>
                  <th className="px-md py-sm">Promised</th>
                  <th className="px-md py-sm"></th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((order) => {
                  const balance = order.quote_total_cents - order.deposit_paid_cents;
                  const nonTerminal = order.status !== "completed" && order.status !== "cancelled";
                  // A lay-buy is not driven from here. Advancing it would
                  // write a `sold` movement without releasing the stock hold
                  // the lay-buy is holding, so one gown would leave stock
                  // twice and never come back — and no sale would exist behind
                  // it. Cancelling it here would strand the hold for good.
                  // Both happen at the till, which has the shift, the drawer
                  // and the receipt, and which already releases the hold.
                  const drivenFromTill = !usesStatusFlow(order.type);
                  return (
                    <tr key={order.id} className="border-t border-border">
                      <td className="px-md py-sm">
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => setSelectedOrderId(order.id)}
                        >
                          {order.reference}
                        </Button>
                      </td>
                      <td className="px-md py-sm text-muted-foreground">
                        {TYPE_LABEL[order.type]}
                      </td>
                      <td className="px-md py-sm text-muted-foreground">
                        {order.institutions?.name ?? order.customers?.full_name ?? "—"}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums text-foreground">
                        {formatZar(order.quote_total_cents)}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                        {formatZar(Math.max(0, balance))}
                      </td>
                      <td className="px-md py-sm text-muted-foreground">
                        {order.promised_date ? formatDate(order.promised_date) : "—"}
                      </td>
                      <td className="px-md py-sm text-right">
                        {nonTerminal && drivenFromTill && (
                          <span className="text-xs text-muted-foreground">Collected at the till</span>
                        )}
                        {nonTerminal && !drivenFromTill && (
                          <>
                            <Button
                              variant="link"
                              size="sm"
                              disabled={advance.isPending}
                              onClick={() => advance.mutate(order)}
                            >
                              Advance
                            </Button>
                            <Button
                              variant="link"
                              size="sm"
                              className="text-danger-fg"
                              disabled={cancel.isPending}
                              onClick={() => {
                                if (confirm(`Cancel order ${order.reference}?`))
                                  cancel.mutate(order);
                              }}
                            >
                              Cancel
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      ))}

      <Pagination result={orders.data} onPageChange={setPage} noun="orders" />

      <InstitutionStatements />

      {creating && (
        <NewOrderModal
          onClose={() => setCreating(false)}
          onCreated={async (reference) => {
            setCreating(false);
            setNotice(
              `${reference} created as a quote. Send the quotation, then confirm it once accepted.`,
            );
            await queryClient.invalidateQueries({ queryKey: ["orders"] });
          }}
        />
      )}

      {selectedOrder && (
        <OrderDetailModal order={selectedOrder} onClose={() => setSelectedOrderId(null)} />
      )}
    </div>
  );
}

function OrderDetailModal({
  order,
  onClose,
}: {
  readonly order: OrderRow;
  readonly onClose: () => void;
}) {
  // The branch that raised the order heads the document — not the branch being
  // viewed. A quotation is a statement by the shop that issued it, so an owner
  // switching branches must not change what a customer's copy says.
  const store = useQuery({
    queryKey: ["stores", "document", order.store_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select(
          "trading_name, address_line1, address_line2, city, postal_code, phone_mobile, phone_landline, email, website, registration_number, vat_number, is_vat_registered, logo_data_uri",
        )
        // Scoped to the branch, not `limit(1)`. Four branches are visible now,
        // so the unfiltered version put whichever row came back first on a
        // customer's quotation — another shop's name, address and VAT number.
        .eq("id", order.store_id)
        .single();
      if (error) throw error;
      return data;
    },
  });

  // Scoped to the order's branch for the same reason as the store block above:
  // a customer paying a Florida quotation must not be given the Northcliff
  // account because that is the branch the owner happens to be viewing.
  const bankAccounts = useQuery({
    queryKey: ["bank-accounts", "document", order.store_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_accounts")
        .select("bank_name, account_name, account_number, branch_code, account_type")
        .eq("store_id", order.store_id)
        .eq("is_active", true)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });

  const payments = useQuery({
    queryKey: ["orders", "account_payments", order.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("account_payments")
        .select("id, amount_cents, method, occurred_at")
        .eq("order_id", order.id)
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return data as AccountPaymentRow[];
    },
  });

  function documentPayload() {
    const s = store.data;
    // The fee lives on the deliveries row; quote_total is what the customer
    // pays, so the subtotal is what is left when both adjustments are undone.
    const deliveryCents = order.deliveries.reduce((sum, d) => sum + d.fee_cents, 0);
    const discountCents = order.discount_cents ?? 0;
    const subtotalCents = order.quote_total_cents + discountCents - deliveryCents;
    return {
      store: {
        tradingName: s?.trading_name ?? "",
        addressLine1: s?.address_line1 ?? null,
        addressLine2: s?.address_line2 ?? null,
        city: s?.city ?? null,
        postalCode: s?.postal_code ?? null,
        phoneMobile: s?.phone_mobile ?? null,
        phoneLandline: s?.phone_landline ?? null,
        email: s?.email ?? null,
        website: s?.website ?? null,
        registrationNumber: s?.registration_number ?? null,
        vatNumber: s?.vat_number ?? null,
        isVatRegistered: s?.is_vat_registered ?? false,
        logoDataUri: store.data?.logo_data_uri ?? null,
        receiptFooter: null,
      },
      subtotalCents,
      discountCents,
      deliveryCents,
      bankAccounts: (bankAccounts.data ?? []).map((account) => ({
        bankName: account.bank_name,
        accountName: account.account_name,
        accountNumber: account.account_number,
        branchCode: account.branch_code,
        accountType: account.account_type,
      })),
      customer: {
        name: order.customers?.full_name ?? order.institutions?.name ?? "Customer",
        phone: order.customers?.phone ?? null,
        email: null,
        institution: order.institutions?.name ?? null,
      },
      lines: order.order_lines.map((line) => ({
        description: lineLabel(line),
        qty: line.qty,
        unitPriceCents: line.unit_price_cents,
        lineTotalCents: line.unit_price_cents * line.qty,
      })),
    };
  }

  // A document is only safe to produce once every part of it has arrived.
  const documentReady = store.data !== undefined && bankAccounts.data !== undefined;

  function openQuotation() {
    const quoteIssuedAt = new Date();
    printDocument(
      renderQuotationHtml({
        ...documentPayload(),
        reference: order.reference,
        issuedAt: quoteIssuedAt,
        validUntil: quotationValidUntil(quoteIssuedAt),
        totalCents: order.quote_total_cents,
        depositRequiredCents: order.deposit_paid_cents > 0 ? order.deposit_paid_cents : null,
        note: null,
      }),
      `Quotation ${order.reference}`,
    );
  }

  function openInvoice() {
    const issuedAt = new Date();
    printDocument(
      renderInvoiceHtml({
        ...documentPayload(),
        reference: order.reference,
        issuedAt,
        dueDate: invoiceDueDate(issuedAt, order.payment_terms_days),
        paymentTermsDays: order.payment_terms_days,
        totalCents: order.quote_total_cents,
        depositPaidCents: order.deposit_paid_cents,
        balanceDueCents: outstandingBalanceCents(order.quote_total_cents, order.deposit_paid_cents),
        note: null,
      }),
      `Invoice ${order.reference}`,
    );
  }

  return (
    <Modal title={order.reference} onClose={onClose}>
      <div className="no-print mb-md flex flex-wrap gap-sm">
        {/* Both queries, not just the store. They resolve independently, and a
            click in the gap produced a document that told the customer this
            branch had no banking details when it has two. An unset branch is a
            real state, so the document cannot tell that apart from "not loaded
            yet" — the button has to wait. */}
        <Button variant="outline" disabled={!documentReady} onClick={openQuotation}>
          Quotation
        </Button>
        <Button variant="outline" disabled={!documentReady} onClick={openInvoice}>
          Invoice
        </Button>
      </div>

      {/* A greyed button with no reason beside it is the worst of both: the
          owner cannot act and cannot tell whether to wait or to call someone. */}
      {!documentReady && (
        <p className="no-print mb-md text-sm text-muted-foreground">
          {store.isError || bankAccounts.isError
            ? errorMessage(
                store.error ?? bankAccounts.error,
                "Could not load this branch's details, so a document would be wrong. Reload to try again.",
              )
            : "Loading this branch's details..."}
        </p>
      )}
      <div className="grid grid-cols-2 gap-md text-sm">
        <div>
          <p className="text-xs uppercase text-muted-foreground">Type</p>
          <p className="mt-xs text-foreground">{TYPE_LABEL[order.type]}</p>
        </div>
        <div>
          <p className="text-xs uppercase text-muted-foreground">Status</p>
          <p className="mt-xs text-foreground">{STATUS_LABEL[order.status]}</p>
        </div>
      </div>

      {order.deliveries.length > 0 && (
        <div className="mt-md rounded-md border border-border p-sm text-sm">
          <p className="font-medium text-foreground">Delivery</p>
          {order.deliveries.map((d) => (
            <p key={d.id} className="mt-xs text-muted-foreground">
              {d.provider} · {formatZar(d.fee_cents)} · {d.destination_address}
              {d.tracking_reference ? ` · ${d.tracking_reference}` : ""}
            </p>
          ))}
        </div>
      )}

      <div className="mt-md">
        <h3 className="mb-sm text-sm font-semibold text-foreground">Items</h3>
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-sm py-sm">Item</th>
                <th className="px-sm py-sm text-right">Qty</th>
                <th className="px-sm py-sm text-right">Unit price</th>
              </tr>
            </thead>
            <tbody>
              {order.order_lines.map((line) => (
                <tr key={line.id} className="border-t border-border">
                  <td className="px-sm py-sm text-foreground">{lineLabel(line)}</td>
                  <td className="px-sm py-sm text-right tabular-nums">{line.qty}</td>
                  <td className="px-sm py-sm text-right tabular-nums">
                    {formatZar(line.unit_price_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-md">
        <div className="mb-sm flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Payments</h3>
          <p className="text-sm font-medium text-foreground">
            Balance due:{" "}
            {formatZar(Math.max(0, order.quote_total_cents - order.deposit_paid_cents))}
          </p>
        </div>
        {payments.isError && (
          <p className="text-sm text-danger-fg">
            {payments.error instanceof Error ? payments.error.message : "Failed to load payments"}
          </p>
        )}
        {payments.isSuccess && payments.data.length === 0 && (
          <p className="text-sm text-muted-foreground">No payments recorded yet.</p>
        )}
        {payments.isSuccess && payments.data.length > 0 && (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-sm py-sm">When</th>
                  <th className="px-sm py-sm">Method</th>
                  <th className="px-sm py-sm text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {payments.data.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="px-sm py-sm text-muted-foreground">
                      {new Date(p.occurred_at).toLocaleString("en-ZA", {
                        timeZone: "Africa/Johannesburg",
                      })}
                    </td>
                    <td className="px-sm py-sm capitalize text-foreground">{p.method}</td>
                    <td className="px-sm py-sm text-right tabular-nums">
                      {formatZar(p.amount_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

interface StatementRow {
  institution_id: string;
  order_id: string;
  reference: string;
  balance_due_cents: number;
  due_at: string;
}

/** OQ14: invoice-on-account, 30-day terms, statement generation required —
 * reuses institution_statements (already derives due_at/balance_due_cents
 * from orders/account_payments; nothing new to compute here). */
function InstitutionStatements() {
  const statements = useQuery({
    queryKey: ["orders", "institution_statements"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_statements")
        .select("institution_id, order_id, reference, balance_due_cents, due_at")
        .gt("balance_due_cents", 0);
      if (error) throw error;
      return data as StatementRow[];
    },
  });

  const institutions = useQuery({
    queryKey: ["orders", "institutions_for_statements"],
    queryFn: async () => {
      const { data, error } = await supabase.from("institutions").select("id, name");
      if (error) throw error;
      return data as { id: string; name: string }[];
    },
  });

  const grouped = useMemo(() => {
    const nameById = new Map((institutions.data ?? []).map((i) => [i.id, i.name]));
    const groups = new Map<string, { name: string; rows: StatementRow[] }>();
    for (const row of statements.data ?? []) {
      const existing = groups.get(row.institution_id) ?? {
        name: nameById.get(row.institution_id) ?? "Unknown institution",
        rows: [],
      };
      existing.rows.push(row);
      groups.set(row.institution_id, existing);
    }
    return [...groups.values()];
  }, [statements.data, institutions.data]);

  function handleExportCsv() {
    const csvRows = grouped.flatMap((g) =>
      g.rows.map((r) => ({
        Institution: g.name,
        Reference: r.reference,
        "Balance due (R)": (r.balance_due_cents / 100).toFixed(2),
        "Due date": formatDate(r.due_at),
      })),
    );
    downloadCsv(`institution-statements-${new Date().toISOString().slice(0, 10)}.csv`, csvRows);
  }

  return (
    <div className="mt-2xl">
      <div className="mb-md flex items-center justify-between">
        <h2 className="text-xl font-semibold text-foreground">Institution statements</h2>
        {grouped.length > 0 && (
          <div className="no-print flex gap-sm">
            <Button variant="outline" onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              Print / Save as PDF
            </Button>
          </div>
        )}
      </div>

      {statements.isError && (
        <p className="text-sm text-danger-fg">
          {statements.error instanceof Error
            ? statements.error.message
            : "Failed to load institution statements"}
        </p>
      )}

      {statements.isSuccess && grouped.length === 0 && (
        <EmptyState
          title="Nothing outstanding"
          description="No institution currently has a balance due on account."
        />
      )}

      {grouped.map((group) => (
        <div key={group.name} className="mb-md">
          <h3 className="mb-xs text-sm font-medium text-foreground">{group.name}</h3>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Reference</th>
                  <th className="px-md py-sm text-right">Balance due</th>
                  <th className="px-md py-sm">Due date</th>
                </tr>
              </thead>
              <tbody>
                {group.rows.map((r) => (
                  <tr key={r.order_id} className="border-t border-border">
                    <td className="px-md py-sm text-foreground">{r.reference}</td>
                    <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                      {formatZar(r.balance_due_cents)}
                    </td>
                    <td className="px-md py-sm text-muted-foreground">{formatDate(r.due_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      ))}
    </div>
  );
}
