import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar, isLowStock, projectStockLevel } from "@sammys/core";
import type { ProductRow, StockLevelRow, VariantRow } from "../lib/catalogue/useCatalogue";
import { Modal } from "./Modal";
import { variantDetail } from "@sammys/core";

function variantLabel(variant: VariantRow): string {
  return variantDetail({
    size: variant.size,
    type: variant.type,
    academicLevel: variant.academic_level,
    colour: variant.colour,
    fabric: variant.fabric,
    hoodStyle: variant.hood_style,
    trim: variant.trim,
  });
}

/**
 * A grid of taps, not a dropdown (BRIEF §7.1) — size/level pickers on a shop floor
 * are faster as a grid a cashier can hit without looking, especially one-handed
 * while the other hand is already reaching for the gown.
 *
 * A variant that's both sellable and hireable never guesses which one the
 * cashier meant (BRIEF: "prompts for which") — its tile renders two small price
 * buttons instead of one, so the choice stays a single tap.
 */
export function VariantPickerModal({
  product,
  variants,
  stockByVariant,
  onSelect,
  onClose,
}: {
  readonly product: ProductRow;
  readonly variants: readonly VariantRow[];
  readonly stockByVariant: ReadonlyMap<string, StockLevelRow>;
  readonly onSelect: (variant: VariantRow, kind: "sale" | "hire") => void;
  readonly onClose: () => void;
}) {
  return (
    <Modal title={product.name} onClose={onClose}>
      <View className="flex-row flex-wrap gap-sm">
        {variants.map((variant) => {
          const sellable = variant.sale_price_cents !== null;
          const hireable = variant.hire_price_cents !== null;
          const level = stockByVariant.get(variant.id);
          const projected = projectStockLevel(variant.id, level ? { variantId: variant.id, qtyOnHand: level.qty_on_hand, qtyOnHire: level.qty_on_hire, qtyReserved: level.qty_reserved } : null, []);
          const low = isLowStock(projected, variant.reorder_point);

          if (sellable && hireable) {
            return (
              <View
                key={variant.id}
                className="items-center justify-center rounded-lg border border-neutral-300 bg-white px-sm py-xs"
                style={{ minWidth: 120, minHeight: tapTarget.posPrimary }}
              >
                <Text className="text-sm font-medium text-neutral-900">{variantLabel(variant)}</Text>
                <View className="mt-xs flex-row gap-xs">
                  <Pressable
                    onPress={() => onSelect(variant, "sale")}
                    className="items-center justify-center rounded-md bg-navy-50 px-sm active:bg-navy-100"
                    style={{ minHeight: 40, justifyContent: "center" }}
                  >
                    <Text className="text-xs font-medium text-navy-700">Sell {formatZar(variant.sale_price_cents!)}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onSelect(variant, "hire")}
                    className="items-center justify-center rounded-md bg-navy-50 px-sm active:bg-navy-100"
                    style={{ minHeight: 40, justifyContent: "center" }}
                  >
                    <Text className="text-xs font-medium text-navy-700">Hire {formatZar(variant.hire_price_cents!)}</Text>
                  </Pressable>
                </View>
                {low && <Text className="mt-xs text-xs text-warning-fg">Low stock — verify on shelf</Text>}
              </View>
            );
          }

          const available = sellable || hireable;
          const kind: "sale" | "hire" = sellable ? "sale" : "hire";
          const price = sellable ? variant.sale_price_cents : variant.hire_price_cents;

          return (
            <Pressable
              key={variant.id}
              onPress={() => available && onSelect(variant, kind)}
              disabled={!available}
              className={`items-center justify-center rounded-lg border px-md ${available ? "border-neutral-300 bg-white active:bg-navy-50" : "border-neutral-100 bg-neutral-50"}`}
              style={{ minWidth: 88, minHeight: tapTarget.posPrimary }}
            >
              <Text className={`text-base font-medium ${available ? "text-neutral-900" : "text-neutral-400"}`}>
                {variantLabel(variant)}
              </Text>
              {available ? (
                <Text className="text-xs text-neutral-500">
                  {formatZar(price!)}
                  {kind === "hire" ? " hire" : ""}
                </Text>
              ) : (
                <Text className="text-xs text-warning-fg">Not priced</Text>
              )}
              {available && low && (
                <Text className="text-xs text-warning-fg">Low stock — verify on shelf</Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </Modal>
  );
}
