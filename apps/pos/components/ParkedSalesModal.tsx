import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type CartLineInput, formatZar } from "@sammys/core";
import { EmptyState, FilterMenu, ListScreen } from "./ListScreen";
import { type ParkedSaleRow, parseParkedCart } from "../lib/cart/parkedSales";
import { useCart } from "../lib/cart/CartContext";

type Sort = "recent" | "oldest" | "value";

const SORTS = [
  { key: "recent" as const, label: "Newest" },
  { key: "oldest" as const, label: "Oldest" },
  { key: "value" as const, label: "Value" },
];

interface ParsedSale {
  readonly row: ParkedSaleRow;
  readonly lines: readonly CartLineInput[];
  readonly itemCount: number;
  readonly valueCents: number;
  readonly summary: string;
  readonly parkedAt: number;
}

function parse(row: ParkedSaleRow): ParsedSale {
  let lines: CartLineInput[] = [];
  try {
    lines = JSON.parse(row.cart) as CartLineInput[];
  } catch {
    // A parked cart that won't parse is corrupt, not a crash — show it as
    // empty so the cashier can still see it exists rather than losing the row.
    lines = [];
  }
  return {
    row,
    lines,
    itemCount: lines.reduce((sum, line) => sum + line.qty, 0),
    valueCents: lines.reduce((sum, line) => sum + line.unitPriceCents * line.qty, 0),
    summary: lines.map((line) => line.description).join(", "),
    parkedAt: Date.parse(row.parked_at),
  };
}

function howLongAgo(parkedAt: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - parkedAt) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/**
 * Parked sales as a working list. Previously a bare dialog showing only a
 * timestamp and an item count, with no search and no sense of what was in the
 * cart — which is exactly what you need to know before resuming one, since a
 * parked cart holds stock a customer is waiting on.
 */
export function ParkedSalesModal({
  sales,
  onClose,
}: {
  readonly sales: readonly ParkedSaleRow[];
  readonly onClose: () => void;
}) {
  const { replaceLines } = useCart();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");

  const parsed = useMemo(() => sales.map(parse), [sales]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = parsed.filter(
      (sale) =>
        q.length === 0 ||
        sale.summary.toLowerCase().includes(q) ||
        (sale.row.label ?? "").toLowerCase().includes(q),
    );
    return [...filtered].sort((a, b) => {
      if (sort === "oldest") return a.parkedAt - b.parkedAt;
      if (sort === "value") return b.valueCents - a.valueCents;
      return b.parkedAt - a.parkedAt;
    });
  }, [parsed, query, sort]);

  const heldValue = parsed.reduce((sum, sale) => sum + sale.valueCents, 0);

  return (
    <ListScreen
      title="Parked sales"
      subtitle={
        parsed.length === 0
          ? "Nothing parked"
          : `${parsed.length} parked · ${formatZar(heldValue)} held`
      }
      searchPlaceholder="Search by item or label"
      query={query}
      onQueryChange={setQuery}
      chipRows={
        <View className="mt-sm flex-row items-center gap-sm">
          <FilterMenu options={SORTS} active={sort} onSelect={setSort} prefix="↕ " />
        </View>
      }
      onClose={onClose}
    >
      {parsed.length === 0 && (
        <EmptyState
          title="Nothing parked"
          body="Park a sale to hold a cart while you serve someone else — it'll wait here until you resume it."
        />
      )}

      {parsed.length > 0 && visible.length === 0 && (
        <EmptyState title="No match" body="Nothing parked matches that search." />
      )}

      <View className="gap-sm">
        {visible.map((sale) => (
          <Pressable
            key={sale.row.id}
            onPress={() => {
              replaceLines(parseParkedCart(sale.row));
              onClose();
            }}
            className="rounded-lg border border-neutral-200 bg-white p-md active:bg-neutral-50"
          >
            <View className="flex-row items-start justify-between">
              <View className="flex-1 pr-sm">
                <Text className="text-base font-medium text-neutral-900">
                  {sale.row.label ?? `${sale.itemCount} item${sale.itemCount === 1 ? "" : "s"}`}
                </Text>
                <Text className="text-xs text-neutral-500">{howLongAgo(sale.parkedAt)}</Text>
              </View>
              <Text className="text-base font-semibold text-neutral-900">{formatZar(sale.valueCents)}</Text>
            </View>

            {sale.summary.length > 0 && (
              <Text className="mt-sm text-sm text-neutral-700" numberOfLines={2}>
                {sale.summary}
              </Text>
            )}

            <Text className="mt-sm text-xs font-medium text-navy-500">Tap to resume</Text>
          </Pressable>
        ))}
      </View>
    </ListScreen>
  );
}
