import { useMemo, useState } from "react";
import { FlatList, Image, Pressable, Text, View } from "react-native";
import { space } from "@sammys/ui/tokens";
import { formatZar } from "@sammys/core";
import type { Catalogue, ProductRow, VariantRow } from "../lib/catalogue/useCatalogue";
import { variantImageUrl } from "../lib/catalogue/imageUrl";
import { useCart } from "../lib/cart/CartContext";
import { VariantPickerModal } from "./VariantPickerModal";
import { variantDetail, variantLabel } from "@sammys/core";

/** Maps a catalogue row onto the shared label's shape. Kept in one place so a
 * new distinguishing attribute reaches the cart, the receipt and the grid at
 * once rather than three times. */
function descriptorOf(variant: VariantRow) {
  return {
    size: variant.size,
    type: variant.type,
    academicLevel: variant.academic_level,
    colour: variant.colour,
    fabric: variant.fabric,
    hoodStyle: variant.hood_style,
    trim: variant.trim,
  };
}

/** A variant with no sale price is real catalogue data, just not sellable yet (packages/core's needsPricing). */
function isSellableNow(variant: VariantRow): boolean {
  return variant.sale_price_cents !== null;
}

function isHireableNow(variant: VariantRow): boolean {
  return variant.hire_price_cents !== null;
}

export function ProductGrid({
  catalogue,
  categoryId,
  searchQuery,
}: {
  readonly catalogue: Catalogue;
  readonly categoryId: string | null;
  readonly searchQuery: string;
}) {
  const { addLine } = useCart();
  const [pickerProduct, setPickerProduct] = useState<ProductRow | null>(null);

  const variantsByProduct = useMemo(() => {
    const map = new Map<string, VariantRow[]>();
    for (const variant of catalogue.variants) {
      const list = map.get(variant.product_id) ?? [];
      list.push(variant);
      map.set(variant.product_id, list);
    }
    return map;
  }, [catalogue.variants]);

  const products = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return catalogue.products
      .filter((product) => product.is_sellable === 1 || product.is_hireable === 1)
      .filter((product) => categoryId === null || product.category_id === categoryId)
      .filter((product) => query === "" || product.name.toLowerCase().includes(query))
      .sort((a, b) => b.is_pinned - a.is_pinned);
  }, [catalogue.products, categoryId, searchQuery]);

  function handlePress(product: ProductRow) {
    const variants = variantsByProduct.get(product.id) ?? [];
    const only = variants.length === 1 ? variants[0] : undefined;
    if (only) {
      const sellable = isSellableNow(only);
      const hireable = isHireableNow(only);
      // Ambiguous (supports both) still needs a prompt — never guess which one
      // the cashier meant (BRIEF §7.1: "prompts for which, or defaults per
      // product config" — no per-product default exists to fall back to).
      if (sellable && !hireable) {
        addToCart(product, only, "sale");
        return;
      }
      if (hireable && !sellable) {
        addToCart(product, only, "hire");
        return;
      }
    }
    setPickerProduct(product);
  }

  function addToCart(product: ProductRow, variant: VariantRow, kind: "sale" | "hire") {
    if (kind === "sale") {
      if (!isSellableNow(variant)) return;
      addLine({
        variantId: variant.id,
        description: variantLabel({ productName: product.name, ...descriptorOf(variant) }),
        qty: 1,
        unitPriceCents: variant.sale_price_cents!,
      });
      return;
    }
    if (!isHireableNow(variant)) return;
    addLine({
      variantId: variant.id,
      description: `${variantLabel({ productName: product.name, ...descriptorOf(variant) })} — Hire`,
      qty: 1,
      unitPriceCents: variant.hire_price_cents!,
      kind: "hire",
      depositCentsPerUnit: variant.deposit_cents ?? 0,
    });
  }

  return (
    <>
      <FlatList
        data={products}
        keyExtractor={(item) => item.id}
        numColumns={3}
        contentContainerStyle={{ padding: space.sm }}
        columnWrapperStyle={{ gap: space.sm }}
        ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
        renderItem={({ item }) => {
          const variants = variantsByProduct.get(item.id) ?? [];
          const anyAvailable = variants.some((v) => isSellableNow(v) || isHireableNow(v));
          const only = variants.length === 1 ? variants[0] : undefined;
          // Variants of one product differ by cut and fabric as well as size,
          // and those change the price — an Oxford in cashmere is not an Oxford
          // in polyester. A single figure, or the word "sizes", hid exactly the
          // difference a cashier needs to see.
          const sellingPrices = variants
            .map((v) => v.sale_price_cents ?? v.hire_price_cents)
            .filter((cents): cents is number => cents !== null);
          const lowest = sellingPrices.length > 0 ? Math.min(...sellingPrices) : null;
          const highest = sellingPrices.length > 0 ? Math.max(...sellingPrices) : null;

          const priceLabel = only
            ? isSellableNow(only)
              ? formatZar(only.sale_price_cents ?? 0)
              : isHireableNow(only)
                ? `${formatZar(only.hire_price_cents ?? 0)} hire`
                : ""
            : lowest === null || highest === null
              ? ""
              : lowest === highest
                ? formatZar(lowest)
                : // A range says "these are not all one price" without pretending
                  // to know which one is wanted.
                  `${formatZar(lowest)}–${formatZar(highest)}`;

          const detailLabel = only
            ? variantDetail({
                size: only.size,
                type: only.type,
                academicLevel: only.academic_level,
                colour: only.colour,
                fabric: only.fabric,
              })
            : variants.length > 1
              ? `${variants.length} options`
              : "";
          // Any variant's photo stands in for the product in the grid; the
          // variant picker shows the specific one once a size is chosen.
          const imageUrl = variantImageUrl(variants.find((v) => v.image_path)?.image_path);
          const available = variants.reduce(
            (sum, v) => sum + (catalogue.stockByVariant.get(v.id)?.qty_on_hand ?? 0),
            0,
          );

          return (
            <Pressable
              onPress={() => handlePress(item)}
              disabled={!anyAvailable}
              className={`flex-1 overflow-hidden rounded-lg border ${anyAvailable ? "border-neutral-200 bg-white active:bg-neutral-50" : "border-neutral-100 bg-neutral-50"}`}
            >
              {/* A photo when one exists, otherwise a tinted monogram — never an
                  empty grey box, since most of the catalogue has no photo yet
                  and an image can also fail to load offline. */}
              <View className="items-center justify-center bg-navy-50" style={{ height: 96 }}>
                {imageUrl ? (
                  <Image source={{ uri: imageUrl }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
                ) : (
                  <Text className="text-2xl font-semibold text-navy-200">{item.name.charAt(0).toUpperCase()}</Text>
                )}
              </View>

              <View className="p-sm">
                <Text
                  className={`text-sm font-medium ${anyAvailable ? "text-neutral-900" : "text-neutral-400"}`}
                  numberOfLines={2}
                >
                  {item.name}
                </Text>
                {detailLabel !== "" && (
                  <Text className="text-xs text-neutral-500" numberOfLines={1}>
                    {detailLabel}
                  </Text>
                )}
                {anyAvailable ? (
                  <View className="mt-xs flex-row items-center justify-between">
                    <Text className="text-sm font-semibold text-navy-700">{priceLabel}</Text>
                    <Text className={`text-xs ${available > 0 ? "text-neutral-500" : "text-danger-fg"}`}>
                      {available > 0 ? `${available} avail` : "None left"}
                    </Text>
                  </View>
                ) : (
                  <Text className="mt-xs text-xs text-warning-fg">Not priced yet</Text>
                )}
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View className="items-center p-xl">
            <Text className="text-sm text-neutral-500">
              {catalogue.products.length === 0
                ? "No catalogue synced yet — check the sync status above."
                : "No products match."}
            </Text>
          </View>
        }
      />

      {pickerProduct && (
        <VariantPickerModal
          product={pickerProduct}
          variants={variantsByProduct.get(pickerProduct.id) ?? []}
          stockByVariant={catalogue.stockByVariant}
          onSelect={(variant, kind) => {
            addToCart(pickerProduct, variant, kind);
            setPickerProduct(null);
          }}
          onClose={() => setPickerProduct(null)}
        />
      )}
    </>
  );
}
