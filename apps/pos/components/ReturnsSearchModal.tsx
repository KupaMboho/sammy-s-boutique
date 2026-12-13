import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatZar } from "@sammys/core";
import { EmptyState, FilterMenu, ListScreen, SegmentedRow } from "./ListScreen";
import {
  type OpenAgreementSummary,
  type OutstandingReturn,
  type ReturnHistoryEntry,
  type ReturnHistoryItem,
  loadOutstandingReturns,
  loadReturnHistory,
} from "../lib/hire/hireLineLookup";

export interface SelectedAgreement {
  readonly agreement: OpenAgreementSummary;
  readonly customerName: string;
  readonly customerPhone: string;
}

type Tab = "outstanding" | "history";
type Filter = "all" | "overdue" | "today" | "upcoming";
type Sort = "due" | "name" | "value";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Due today" },
  { key: "upcoming", label: "Upcoming" },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: "due", label: "Due date" },
  { key: "name", label: "Customer" },
  { key: "value", label: "Deposit held" },
];

function formatDue(dueDate: string, daysOverdue: number): string {
  const date = new Date(`${dueDate}T00:00:00Z`).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
  });
  if (daysOverdue > 0) return `${date} · ${daysOverdue} day${daysOverdue === 1 ? "" : "s"} overdue`;
  if (daysOverdue === 0) return `${date} · due today`;
  return `${date} · in ${Math.abs(daysOverdue)} day${daysOverdue === -1 ? "" : "s"}`;
}

/**
 * Everything still out, as a working list rather than an empty search box.
 *
 * The previous screen showed nothing until you typed, which only served the
 * case where a customer is standing there — but the shop also needs to see who
 * is overdue, chase them, and work through a graduation-day queue. Search is
 * still first-class (BRIEF §7.1: phone is the primary lookup, then name, then
 * the receipt reference) — it now filters a list that is useful on its own.
 */
export function ReturnsSearchModal({
  onSelectAgreement,
  onClose,
}: {
  readonly onSelectAgreement: (selection: SelectedAgreement) => void;
  readonly onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("outstanding");
  const [rows, setRows] = useState<readonly OutstandingReturn[] | null>(null);
  const [history, setHistory] = useState<readonly ReturnHistoryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("due");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await loadOutstandingReturns();
        if (!cancelled) setRows(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load outstanding returns");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Loaded on first open of the tab, not upfront — the counter's common case
  // is processing a return, not auditing one.
  useEffect(() => {
    if (tab !== "history" || history !== null) return;
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await loadReturnHistory();
        if (!cancelled) setHistory(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load return history");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, history]);

  const visibleHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length === 0) return history ?? [];
    return (history ?? []).filter(
      (entry) =>
        entry.customerPhone.toLowerCase().includes(q) ||
        entry.customerName.toLowerCase().includes(q) ||
        (entry.deviceReference ?? "").toLowerCase().includes(q) ||
        entry.items.some((item) => item.description.toLowerCase().includes(q)),
    );
  }, [history, query]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = (rows ?? []).filter((row) => {
      if (filter === "overdue" && row.daysOverdue <= 0) return false;
      if (filter === "today" && row.daysOverdue !== 0) return false;
      if (filter === "upcoming" && row.daysOverdue >= 0) return false;
      if (q.length === 0) return true;
      return (
        row.customerPhone.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        (row.deviceReference ?? "").toLowerCase().includes(q) ||
        row.itemsSummary.toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sort === "name") return a.customerName.localeCompare(b.customerName);
      if (sort === "value") return b.depositRemainingCents - a.depositRemainingCents;
      // Most overdue first, then soonest due — the order you'd work the counter in.
      return b.daysOverdue - a.daysOverdue;
    });
  }, [rows, query, filter, sort]);

  const overdueCount = (rows ?? []).filter((row) => row.daysOverdue > 0).length;

  return (
    <ListScreen
      title="Returns"
      subtitle={
        tab === "history"
          ? history === null
            ? "Loading..."
            : `${history.length} past return${history.length === 1 ? "" : "s"}`
          : rows === null
            ? "Loading..."
            : `${rows.length} hire${rows.length === 1 ? "" : "s"} still out` +
              (overdueCount > 0 ? ` · ${overdueCount} overdue` : "")
      }
      searchPlaceholder={tab === "history" ? "Search past returns" : "Phone, name, or receipt number"}
      query={query}
      onQueryChange={setQuery}
      chipRows={
        <View className="mt-sm flex-row items-center gap-sm">
          <SegmentedRow
            options={[
              { key: "outstanding" as const, label: "Outstanding" },
              { key: "history" as const, label: "History" },
            ]}
            active={tab}
            onSelect={setTab}
          />
          <FilterMenu options={FILTERS} active={filter} onSelect={setFilter} hidden={tab !== "outstanding"} />
          <FilterMenu options={SORTS} active={sort} onSelect={setSort} prefix="↕ " hidden={tab !== "outstanding"} />
        </View>
      }
      onClose={onClose}
    >
          {error && <Text className="text-sm text-danger-fg">{error}</Text>}

          {tab === "history" && (
            <>
              {history !== null && history.length === 0 && (
                <EmptyState title="No returns yet" body="Every processed return is kept here — what came back, in what condition, what was charged and what was refunded." />
              )}
              {history !== null && history.length > 0 && visibleHistory.length === 0 && (
                <EmptyState title="No match" body="Nothing matches that search." />
              )}
              <View className="gap-sm">
                {visibleHistory.map((entry) => (
                  <HistoryCard key={entry.id} entry={entry} />
                ))}
              </View>
            </>
          )}

          {tab === "outstanding" && rows !== null && rows.length === 0 && (
            <EmptyState title="Nothing is out on hire" body="Every gown has come back. Hires appear here as soon as they&rsquo;re rung up." />
          )}

          {tab === "outstanding" && rows !== null && rows.length > 0 && visible.length === 0 && (
            <EmptyState title="No match" body="Nothing matches that filter." />
          )}

          <View className="gap-sm" style={{ display: tab === "outstanding" ? "flex" : "none" }}>
            {visible.map((row) => (
              <Pressable
                key={row.agreement.id}
                onPress={() =>
                  onSelectAgreement({
                    agreement: row.agreement,
                    customerName: row.customerName,
                    customerPhone: row.customerPhone,
                  })
                }
                className="rounded-lg border border-neutral-200 bg-white p-md active:bg-neutral-50"
              >
                <View className="flex-row items-start justify-between">
                  <View className="flex-1 pr-sm">
                    <Text className="text-base font-medium text-neutral-900">{row.customerName}</Text>
                    <Text className="text-sm text-neutral-500">{row.customerPhone}</Text>
                  </View>
                  {row.daysOverdue > 0 ? (
                    <View className="rounded bg-danger-bg px-sm py-xs">
                      <Text className="text-xs font-semibold text-danger-fg">OVERDUE</Text>
                    </View>
                  ) : row.daysOverdue === 0 ? (
                    <View className="rounded bg-warning-bg px-sm py-xs">
                      <Text className="text-xs font-semibold text-warning-fg">DUE TODAY</Text>
                    </View>
                  ) : null}
                </View>

                <Text className="mt-sm text-sm text-neutral-700" numberOfLines={2}>
                  {row.itemsOutstanding} item{row.itemsOutstanding === 1 ? "" : "s"} out · {row.itemsSummary}
                </Text>

                <View className="mt-sm flex-row items-center justify-between border-t border-neutral-100 pt-sm">
                  <Text
                    className={`text-xs ${row.daysOverdue > 0 ? "font-medium text-danger-fg" : "text-neutral-500"}`}
                  >
                    {formatDue(row.agreement.dueDate, row.daysOverdue)}
                  </Text>
                  <Text className="text-xs text-neutral-500">
                    {row.depositRemainingCents > 0 ? `${formatZar(row.depositRemainingCents)} held` : "No deposit held"}
                  </Text>
                </View>

                {row.deviceReference && (
                  <Text className="mt-xs text-xs text-neutral-400">{row.deviceReference}</Text>
                )}
              </Pressable>
            ))}
          </View>
    </ListScreen>
  );
}

const CONDITION_LABEL: Record<ReturnHistoryItem["condition"], string> = {
  ok: "Good",
  damaged: "Damaged",
  lost: "Lost",
};

/**
 * One past return, laid out so a disputed charge can be answered from the
 * screen: what came back, in what condition, how late, what that cost, what
 * went back to the customer, and who processed it.
 */
function HistoryCard({ entry }: { readonly entry: ReturnHistoryEntry }) {
  const when = new Date(entry.occurredAt).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <View className="rounded-lg border border-neutral-200 bg-white p-md">
      <View className="flex-row items-start justify-between">
        <View className="flex-1 pr-sm">
          <Text className="text-base font-medium text-neutral-900">{entry.customerName}</Text>
          <Text className="text-sm text-neutral-500">{entry.customerPhone}</Text>
        </View>
        <Text className="text-xs text-neutral-500">{when}</Text>
      </View>

      <View className="mt-sm gap-xs border-t border-neutral-100 pt-sm">
        {entry.items.map((item, index) => (
          <View key={index} className="flex-row items-center justify-between">
            <Text className="flex-1 pr-sm text-sm text-neutral-700" numberOfLines={1}>
              {item.qty > 1 ? `${item.qty}× ` : ""}
              {item.description}
            </Text>
            <View className="flex-row items-center gap-sm">
              {item.daysLate > 0 && (
                <Text className="text-xs text-warning-fg">{item.daysLate}d late</Text>
              )}
              <Text
                className={`text-xs font-medium ${
                  item.condition === "ok"
                    ? "text-success-fg"
                    : item.condition === "damaged"
                      ? "text-warning-fg"
                      : "text-danger-fg"
                }`}
              >
                {CONDITION_LABEL[item.condition]}
              </Text>
            </View>
          </View>
        ))}
      </View>

      <View className="mt-sm flex-row items-center justify-between border-t border-neutral-100 pt-sm">
        <Text className="text-xs text-neutral-500">
          {entry.feesChargedCents > 0 ? `${formatZar(entry.feesChargedCents)} charged` : "No fees"}
        </Text>
        <Text className={`text-xs ${entry.refundedCents > 0 ? "font-medium text-success-fg" : "text-neutral-500"}`}>
          {entry.refundedCents > 0 ? `${formatZar(entry.refundedCents)} refunded` : "No refund"}
        </Text>
      </View>

      {(entry.staffName || entry.deviceReference) && (
        <Text className="mt-xs text-xs text-neutral-400">
          {[entry.staffName, entry.deviceReference].filter(Boolean).join(" · ")}
        </Text>
      )}

      {entry.note && <Text className="mt-xs text-xs italic text-neutral-500">{entry.note}</Text>}
    </View>
  );
}

