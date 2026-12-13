import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  type ActiveReservation,
  type ReservationListEntry,
  loadAllActiveReservations,
} from "../lib/reservations/reservationLookup";
import { EmptyState, FilterMenu, ListScreen } from "./ListScreen";

export interface SelectedReservation {
  readonly reservation: ActiveReservation;
  readonly customerName: string;
  readonly customerPhone: string;
}

type Filter = "all" | "today" | "upcoming" | "lapsing";
type Sort = "collection" | "name" | "expiry";

const FILTERS = [
  { key: "all" as const, label: "All" },
  { key: "today" as const, label: "Collecting today" },
  { key: "upcoming" as const, label: "Upcoming" },
  { key: "lapsing" as const, label: "Lapsing soon" },
];

const SORTS = [
  { key: "collection" as const, label: "Collection date" },
  { key: "name" as const, label: "Customer" },
  { key: "expiry" as const, label: "Expiring first" },
];

/** A hold about to lapse is the one worth chasing — roughly a day's notice. */
const LAPSING_SOON_HOURS = 24;

function formatCollection(date: string, daysUntil: number): string {
  const label = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
  });
  if (daysUntil === 0) return `${label} · collecting today`;
  if (daysUntil < 0) return `${label} · ${Math.abs(daysUntil)} day${daysUntil === -1 ? "" : "s"} ago`;
  return `${label} · in ${daysUntil} day${daysUntil === 1 ? "" : "s"}`;
}

/**
 * Live reservations as a working list.
 *
 * Reservations hold real stock and lapse on a timer, so "who is collecting
 * today" and "which holds are about to expire" are the questions the shop
 * actually has — neither of which an empty search box could answer. Opening
 * this also sweeps every lapsed hold (see loadAllActiveReservations), since
 * expiry is lazy and nothing else enacts it.
 */
export function ReservationsSearchModal({
  storeId,
  deviceId,
  staffId,
  onSelectReservation,
  onClose,
}: {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly onSelectReservation: (selection: SelectedReservation) => void;
  readonly onClose: () => void;
}) {
  const [rows, setRows] = useState<readonly ReservationListEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("collection");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const loaded = await loadAllActiveReservations({ storeId, deviceId, staffId });
        if (!cancelled) setRows(loaded);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load reservations");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storeId, deviceId, staffId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = (rows ?? []).filter((row) => {
      if (filter === "today" && row.daysUntilCollection !== 0) return false;
      if (filter === "upcoming" && row.daysUntilCollection <= 0) return false;
      if (filter === "lapsing" && row.hoursUntilExpiry > LAPSING_SOON_HOURS) return false;
      if (q.length === 0) return true;
      return (
        row.customerPhone.toLowerCase().includes(q) ||
        row.customerName.toLowerCase().includes(q) ||
        row.itemsSummary.toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      if (sort === "name") return a.customerName.localeCompare(b.customerName);
      if (sort === "expiry") return a.hoursUntilExpiry - b.hoursUntilExpiry;
      return a.daysUntilCollection - b.daysUntilCollection;
    });
  }, [rows, query, filter, sort]);

  const lapsingCount = (rows ?? []).filter((row) => row.hoursUntilExpiry <= LAPSING_SOON_HOURS).length;

  return (
    <ListScreen
      title="Reservations"
      subtitle={
        rows === null
          ? "Loading..."
          : `${rows.length} active${lapsingCount > 0 ? ` · ${lapsingCount} lapsing soon` : ""}`
      }
      searchPlaceholder="Phone, name, or item"
      query={query}
      onQueryChange={setQuery}
      chipRows={
        <View className="mt-sm flex-row items-center gap-sm">
          <FilterMenu options={FILTERS} active={filter} onSelect={setFilter} />
          <FilterMenu options={SORTS} active={sort} onSelect={setSort} prefix="↕ " />
        </View>
      }
      onClose={onClose}
    >
      {error && <Text className="text-sm text-danger-fg">{error}</Text>}

      {rows !== null && rows.length === 0 && (
        <EmptyState
          title="No active reservations"
          body="Reserve items from the cart to hold them for a customer — held stock appears here until it's collected or the hold lapses."
        />
      )}

      {rows !== null && rows.length > 0 && visible.length === 0 && (
        <EmptyState title="No match" body="No reservation matches that filter." />
      )}

      <View className="gap-sm">
        {visible.map((row) => (
          <Pressable
            key={row.reservation.id}
            onPress={() =>
              onSelectReservation({
                reservation: row.reservation,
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
              {row.daysUntilCollection === 0 ? (
                <View className="rounded bg-warning-bg px-sm py-xs">
                  <Text className="text-xs font-semibold text-warning-fg">TODAY</Text>
                </View>
              ) : row.hoursUntilExpiry <= LAPSING_SOON_HOURS ? (
                <View className="rounded bg-danger-bg px-sm py-xs">
                  <Text className="text-xs font-semibold text-danger-fg">LAPSING</Text>
                </View>
              ) : null}
            </View>

            <Text className="mt-sm text-sm text-neutral-700" numberOfLines={2}>
              {row.itemCount} item{row.itemCount === 1 ? "" : "s"} held · {row.itemsSummary}
            </Text>

            <View className="mt-sm flex-row items-center justify-between border-t border-neutral-100 pt-sm">
              <Text className="text-xs text-neutral-500">
                {formatCollection(row.reservation.collectionDate, row.daysUntilCollection)}
              </Text>
              <Text
                className={`text-xs ${row.hoursUntilExpiry <= LAPSING_SOON_HOURS ? "font-medium text-danger-fg" : "text-neutral-500"}`}
              >
                {row.hoursUntilExpiry < 1
                  ? "expires within the hour"
                  : `expires in ${row.hoursUntilExpiry}h`}
              </Text>
            </View>
          </Pressable>
        ))}
      </View>
    </ListScreen>
  );
}
