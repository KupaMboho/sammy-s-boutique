import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  type CategoryKey,
  fieldErrors,
  formatUsd,
  productFormSchema,
} from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { ProductPhoto } from "../../components/ProductPhoto";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import {
  type ProductRecord,
  loadProduct,
  saveProduct,
  setProductActive,
  toFormInput,
} from "../../lib/products/saveProduct";

type FormState = ReturnType<typeof toFormInput>;

/** Add or edit a product. `/product/new` adds one. */
export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [product, setProduct] = useState<ProductRecord | null | undefined>(
    isNew ? null : undefined,
  );
  const [form, setForm] = useState<FormState>(toFormInput(null));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isNew || !id) return;
    loadProduct(repo, id).then((p) => {
      setProduct(p);
      setForm(toFormInput(p));
    });
  }, [repo, id, isNew]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm({ ...form, [key]: value });
    if (errors[key]) setErrors({ ...errors, [key]: "" });
  };

  const save = async () => {
    const parsed = productFormSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await saveProduct(repo, writeContext(), isNew ? null : (id ?? null), parsed.data);
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  if (product === undefined) {
    return (
      <Screen>
        <ActivityIndicator color={semantic.primary} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen
        options={{ headerShown: true, title: isNew ? "New product" : "Edit product" }}
      />
      {product?.needsReview && product.reviewNote ? (
        <Banner tone="warning" title="Needs checking" message={product.reviewNote} />
      ) : null}
      {product ? (
        <ProductPhoto productId={product.id} name={form.name} />
      ) : (
        <Text variant="caption" tone="secondary">
          Save the product first, then you can add a photo.
        </Text>
      )}
      <TextField
        label="Name"
        value={form.name}
        onChangeText={(t) => set("name", t)}
        error={errors.name}
        autoCapitalize="words"
      />
      <TextField
        label="Variant (optional)"
        value={form.variant}
        onChangeText={(t) => set("variant", t)}
        placeholder="e.g. 15ml, Pink"
      />

      <Text variant="label">Category</Text>
      <View style={styles.chips}>
        {CATEGORY_KEYS.map((key: CategoryKey) => {
          const on = form.category === key;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => set("category", key)}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text variant="label" tone={on ? "inverse" : "primary"}>
                {CATEGORY_LABELS[key]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <TextField
        label="Sell price (USD)"
        value={form.sellPrice}
        onChangeText={(t) => set("sellPrice", t)}
        error={errors.sellPrice}
        keyboardType="decimal-pad"
        placeholder="Leave blank if not decided"
        hint={form.sellPrice.trim() === "" ? "Without a price it can't be sold." : undefined}
      />
      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField
            label="Multi-buy: qty"
            value={form.multiBuyQty}
            onChangeText={(t) => set("multiBuyQty", t)}
            error={errors.multiBuyQty}
            keyboardType="number-pad"
            placeholder="2"
          />
        </View>
        <View style={styles.flex}>
          <TextField
            label="for (USD)"
            value={form.multiBuyPrice}
            onChangeText={(t) => set("multiBuyPrice", t)}
            keyboardType="decimal-pad"
            placeholder="3.00"
          />
        </View>
      </View>
      {errors.multiBuyPrice ? (
        <Banner tone="danger" title={errors.multiBuyPrice} />
      ) : (
        <Text variant="caption" tone="secondary">
          Optional deal, applied automatically in the cart.
        </Text>
      )}

      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField
            label="Supplier cost each (ZAR)"
            value={form.listCostZar}
            onChangeText={(t) => set("listCostZar", t)}
            error={errors.listCostZar}
            keyboardType="decimal-pad"
            placeholder="15.00"
          />
        </View>
        <View style={styles.flex}>
          <TextField
            label="Pack size"
            value={form.packSize}
            onChangeText={(t) => set("packSize", t)}
            error={errors.packSize}
            keyboardType="number-pad"
          />
        </View>
      </View>
      <TextField
        label="Reorder when down to (optional)"
        value={form.reorderLevel}
        onChangeText={(t) => set("reorderLevel", t)}
        error={errors.reorderLevel}
        keyboardType="number-pad"
      />

      <View style={styles.switchRow}>
        <View style={styles.flex}>
          <Text>Still needs checking</Text>
          <Text variant="caption" tone="secondary">
            Turn off once the price, cost and pack size are confirmed
          </Text>
        </View>
        <Switch
          accessibilityLabel="Still needs checking"
          value={form.needsReview}
          onValueChange={(v) => set("needsReview", v)}
          trackColor={{ true: semantic.primary, false: semantic.borderStrong }}
        />
      </View>

      {product?.sellPriceUsdCents != null && form.sellPrice.trim() !== "" ? (
        <Text variant="caption" tone="secondary">
          Was {formatUsd(product.sellPriceUsdCents)}. Past sales keep the price they were sold at.
        </Text>
      ) : null}
      {saveError ? <Banner tone="danger" title="Not saved" message={saveError} /> : null}
      <Button label={saving ? "Saving…" : "Save"} size="large" disabled={saving} onPress={save} />
      {product ? (
        <Button
          label="Adjust stock"
          variant="secondary"
          onPress={() => router.push(`/adjust/${product.id}`)}
        />
      ) : null}
      {product ? (
        <Button
          label={product.isActive ? "Stop selling this product" : "Sell this product again"}
          variant="ghost"
          onPress={async () => {
            try {
              await setProductActive(repo, writeContext(), product.id, !product.isActive);
              router.back();
            } catch (e) {
              setSaveError(e instanceof Error ? e.message : String(e));
            }
          }}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surface,
  },
  chipOn: { backgroundColor: semantic.secondary, borderColor: semantic.secondary },
  switchRow: { flexDirection: "row", alignItems: "center", gap: space.md },
});
