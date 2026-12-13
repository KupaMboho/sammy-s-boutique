import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { formatZar } from "@sammys/core";
import { tapTarget } from "@sammys/ui/tokens";
import { EmptyState, ListScreen } from "./ListScreen";
import { RefundModal } from "./RefundModal";
import { searchRefundableSales, type PastSale } from "../lib/checkout/saleLookup";

function whenSold(iso: string): string {
  return new Date(iso).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Money back on something already bought.
 *
 * A refund used to be reachable only through Recent sales — this shift's
 * transactions — so a customer returning a gown next week could not be found at
 * all. The cashier's options were to hand cash out of the drawer with no record
 * behind it, or turn the customer away. Both are worse than a till that can
 * look the sale up.
 *
 * Searching the same way Returns does, because it is the same question asked of
 * a different kind of transaction: phone, receipt number, or name. Phone first,
 * since it is what a customer actually remembers.
 *
 * This screen only finds the sale. What can be given back, how much of it, and
 * the approval that releases the money are all RefundModal's job already — the
 * rules for a partial return, an over-return and what has been refunded before
 * live in one place and are not reimplemented here.
 */
export function RefundsSearchModal({
  shiftId,
  onClose,
}: {
  readonly shiftId: string | null;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sales, setSales] = useState<readonly PastSale[]>([]);
  const [searching, setSearching] = useState(false);
  const [chosen, setChosen] = useState<PastSale | null>(null);

  const search = useCallback(async () => {
    setSearching(true);
    try {
      setSales(await searchRefundableSales(query));
    } catch {
      setSales([]);
    } finally {
      setSearching(false);
    }
  }, [query]);

  useEffect(() => {
    // Debounced: a phone number is eleven keystrokes, and querying on each one
    // makes the list flicker through wrong matches on the way to the right one.
    const timer = setTimeout(() => void search(), 250);
    return () => clearTimeout(timer);
  }, [search]);

  if (chosen) {
    return (
      <RefundModal
        transactionId={chosen.id}
        shiftId={shiftId}
        onClose={() => setChosen(null)}
        onRefunded={onClose}
      />
    );
  }

  return (
    <ListScreen
      title="Refunds"
      subtitle="Find the sale, then choose what is coming back"
      searchPlaceholder="Phone, name, or receipt number"
      query={query}
      onQueryChange={setQuery}
      onClose={onClose}
    >
      {query.trim() === "" && (
        <EmptyState
          title="Which sale?"
          body="Search by the customer's phone number, their name, or the receipt number on their slip."
        />
      )}

      {query.trim() !== "" && !searching && sales.length === 0 && (
        <EmptyState
          title="No sale found"
          body="Nothing matches that. Check the number, or try the customer's phone instead of the receipt."
        />
      )}

      <View className="gap-sm">
        {sales.map((sale) => (
          <Pressable
            key={sale.id}
            onPress={() => setChosen(sale)}
            className="rounded-lg border border-neutral-200 bg-white p-md active:bg-neutral-50"
            style={{ minHeight: tapTarget.pos }}
          >
            <View className="flex-row items-start justify-between">
              <View className="flex-1 pr-sm">
                <Text className="text-base font-medium text-neutral-900">
                  {sale.customer_name ?? "Walk-in"}
                </Text>
                <Text className="mt-xs text-xs text-neutral-500">
                  {sale.device_reference}
                  {sale.customer_phone === null ? "" : ` · ${sale.customer_phone}`}
                </Text>
              </View>
              <Text className="text-base font-semibold text-neutral-900">{formatZar(sale.total_cents)}</Text>
            </View>
            <Text className="mt-sm border-t border-neutral-100 pt-sm text-xs text-neutral-500">
              Sold {whenSold(sale.occurred_at)}
            </Text>
          </Pressable>
        ))}
      </View>
    </ListScreen>
  );
}
