import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar } from "@sammys/core";
import { getDb } from "../lib/db";
import { EmptyState, FilterMenu, ListScreen, SegmentedRow } from "./ListScreen";

interface OrderRow {
  id: string;
  reference: string;
  type: string;
  status: string;
  quote_total_cents: number;
  deposit_paid_cents: number;
  /** Server-generated, so null on an order created offline and not yet pulled back. */
  balance_due_cents: number | null;
  promised_date: string | null;
  created_at: string;
  full_name: string | null;
  phone: string | null;
}

type Tab = "open" | "history";
type Filter = "all" | "unpaid" | "due" | "ready";
type Sort = "promised" | "created" | "balance";

const FILTERS = [
  { key: "all" as const, label: "All" },
  { key: "unpaid" as const, label: "Balance owing" },
  { key: "due" as const, label: "Due / overdue" },
  { key: "ready" as const, label: "Ready" },
];

const SORTS = [
  { key: "promised" as const, label: "Promised date" },
  { key: "created" as const, label: "Newest" },
  { key: "balance" as const, label: "Balance" },
];

const TYPE_LABEL: Record<string, string> = {
  custom_manufacture: "Custom",
  courier_delivery: "Courier",
  institution_bulk: "Bulk",
};

const STATUS_LABEL: Record<string, string> = {
  quoted: "Quoted",
  confirmed: "Confirmed",
  in_production: "In production",
  ready: "Ready",
  collected: "Collected",
  dispatched: "Dispatched",
  completed: "Completed",
  cancelled: "Cancelled",
};

/** Falls back to the arithmetic when the generated column hasn't synced yet. */
function balanceOf(row: OrderRow): number {
  return row.balance_due_cents ?? row.quote_total_cents - row.deposit_paid_cents;
}

function daysUntil(date: string | null): number | null {
  if (!date) return null;
  const today = new Date().toISOString().slice(0, 10);
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/**
 * Orders as a working list, split into what's live and what's closed.
 *
 * An order runs for weeks (quoted -> confirmed -> in production -> ready ->
 * collected), unlike a counter sale, so the questions are "what's promised
 * this week", "who still owes a balance" and "what's ready for collection" —
 * none of which the previous search-only screen could answer. Completed and
 * cancelled orders move to History rather than vanishing, since a customer
 * disputing a finished order is exactly when you need it.
 */
export function OrdersHomeModal({
  onNewOrder,
  onSelectOrder,
  onClose,
}: {
  readonly onNewOrder: () => void;
  readonly onSelectOrder: (orderId: string) => void;
  readonly onClose: () => void;
}) {
  const [rows, setRows] = useState<readonly OrderRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("open");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("promised");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await getDb();
        const loaded = await db.getAllAsync<OrderRow>(
          `select o.id, o.reference, o.type, o.status, o.quote_total_cents, o.deposit_paid_cents,
                  o.balance_due_cents, o.promised_date, o.created_at, c.full_name, c.phone
           from orders o left join customers c on c.id = o.customer_id
           order by o.created_at desc`,
        );
        if (!cancelled) setRows(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load orders");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const { open, history } = useMemo(() => {
    const closed = new Set(["completed", "cancelled"]);
    return {
      open: (rows ?? []).filter((row) => !closed.has(row.status)),
      history: (rows ?? []).filter((row) => closed.has(row.status)),
    };
  }, [rows]);

  const visible = useMemo(() => {
    const source = tab === "open" ? open : history;
    const q = query.trim().toLowerCase();
    const filtered = source.filter((row) => {
      if (tab === "open") {
        const due = daysUntil(row.promised_date);
        if (filter === "unpaid" && balanceOf(row) <= 0) return false;
        if (filter === "due" && (due === null || due > 0)) return false;
        if (filter === "ready" && row.status !== "ready") return false;
      }
      if (q.length === 0) return true;
      return (
        row.reference.toLowerCase().includes(q) ||
        (row.full_name ?? "").toLowerCase().includes(q) ||
        (row.phone ?? "").toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sort === "balance") return balanceOf(b) - balanceOf(a);
      if (sort === "created") return b.created_at.localeCompare(a.created_at);
      // Undated orders sort last rather than first — a missing promise isn't urgent.
      const aDue = a.promised_date ?? "9999-12-31";
      const bDue = b.promised_date ?? "9999-12-31";
      return aDue.localeCompare(bDue);
    });
  }, [tab, open, history, query, filter, sort]);

  const owing = open.reduce((sum, row) => sum + balanceOf(row), 0);

  return (
    <ListScreen
      title="Orders"
      subtitle={
        rows === null
          ? "Loading..."
          : tab === "open"
            ? `${open.length} open${owing > 0 ? ` · ${formatZar(owing)} owing` : ""}`
            : `${history.length} completed or cancelled`
      }
      searchPlaceholder="Order number, customer, or phone"
      query={query}
      onQueryChange={setQuery}
      chipRows={
        <View className="mt-sm flex-row items-center gap-sm">
          <SegmentedRow
            options={[
              { key: "open" as const, label: "Open" },
              { key: "history" as const, label: "History" },
            ]}
            active={tab}
            onSelect={setTab}
          />
          <FilterMenu options={FILTERS} active={filter} onSelect={setFilter} hidden={tab !== "open"} />
          <FilterMenu options={SORTS} active={sort} onSelect={setSort} prefix="↕ " />
        </View>
      }
      onClose={onClose}
    >
      {error && <Text className="text-sm text-danger-fg">{error}</Text>}

      {tab === "open" && (
        <Pressable
          onPress={onNewOrder}
          className="mb-md items-center rounded-md bg-navy-500 py-md active:bg-navy-600"
          style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
        >
          <Text className="text-base font-medium text-white">New order</Text>
        </Pressable>
      )}

      {rows !== null && visible.length === 0 && (
        <EmptyState
          title={tab === "open" ? "No open orders" : "No past orders"}
          body={
            tab === "open"
              ? "Custom manufacture, courier and bulk institution orders appear here while they're in progress."
              : "Completed and cancelled orders are kept here for reference."
          }
        />
      )}

      <View className="gap-sm">
        {visible.map((row) => {
          const due = daysUntil(row.promised_date);
          const overdue = tab === "open" && due !== null && due < 0;
          return (
            <Pressable
              key={row.id}
              onPress={() => onSelectOrder(row.id)}
              className="rounded-lg border border-neutral-200 bg-white p-md active:bg-neutral-50"
            >
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-sm">
                  <Text className="text-base font-medium text-neutral-900">
                    {row.full_name ?? "No customer"}
                  </Text>
                  <Text className="text-xs text-neutral-500">
                    {row.reference} · {TYPE_LABEL[row.type] ?? row.type}
                  </Text>
                </View>
                <View className={`rounded px-sm py-xs ${overdue ? "bg-danger-bg" : "bg-neutral-100"}`}>
                  <Text className={`text-xs font-semibold ${overdue ? "text-danger-fg" : "text-neutral-700"}`}>
                    {overdue ? "OVERDUE" : (STATUS_LABEL[row.status] ?? row.status)}
                  </Text>
                </View>
              </View>

              <View className="mt-sm flex-row items-center justify-between border-t border-neutral-100 pt-sm">
                <Text className="text-xs text-neutral-500">
                  {row.promised_date
                    ? `Promised ${new Date(`${row.promised_date}T00:00:00Z`).toLocaleDateString("en-ZA", {
                        timeZone: "Africa/Johannesburg",
                        day: "2-digit",
                        month: "short",
                      })}`
                    : "No promised date"}
                </Text>
                <Text
                  className={`text-xs ${balanceOf(row) > 0 ? "font-medium text-warning-fg" : "text-success-fg"}`}
                >
                  {balanceOf(row) > 0
                    ? `${formatZar(balanceOf(row))} owing of ${formatZar(row.quote_total_cents)}`
                    : `Paid ${formatZar(row.quote_total_cents)}`}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </ListScreen>
  );
}
