import {
  type PurchaseLineInput,
  fieldErrors,
  formatCents,
  formatRate,
  formatUsd,
  formatZar,
  planPurchase,
  purchaseHeaderSchema,
  purchaseLineSchema,
  zarToUsdCents,
} from "@sammys/core";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, semantic, space, tapTarget } from "@sammys/ui";
import { MoneyRow } from "../components/MoneyRow";
import { ProductPickerSheet } from "../components/ProductPickerSheet";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { useProducts } from "../lib/data/useProducts";
import { receiveStock } from "../lib/purchases/purchases";
import { loadDefaultRate, todayInHarare } from "../lib/settings/fx";
import { type Supplier, listSuppliers } from "../lib/suppliers/suppliers";

interface LineDraft {
  readonly productId: string;
  readonly name: string;
  readonly packs: string;
  readonly packSize: string;
  readonly looseUnits: string;
  readonly unitCostZar: string;
}

/**
 * Stock arriving from the supplier, in rand. The rate starts at the default and
 * can be changed for this purchase only. A live preview shows each line's landed
 * cost in dollars before anything is saved.
 */
export default function ReceiveScreen() {
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const { products } = useProducts();
  const [suppliers, setSuppliers] = useState<readonly Supplier[]>([]);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [purchasedOn, setPurchasedOn] = useState(todayInHarare());
  const [rate, setRate] = useState("");
  const [extra, setExtra] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<readonly LineDraft[]>([]);
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadDefaultRate(repo).then((r) => setRate(formatRate(r)));
    listSuppliers(repo).then((list) => {
      setSuppliers(list);
      if (list.length === 1) setSupplierId(list[0]!.id);
    });
  }, [repo]);

  const header = purchaseHeaderSchema.safeParse({
    purchasedOn,
    rate,
    extraCostsZar: extra,
    note,
  });
  const parsedLines = lines.map((l) => purchaseLineSchema.safeParse(l));

  const preview = (() => {
    if (!header.success || lines.length === 0 || parsedLines.some((p) => !p.success)) return null;
    try {
      return planPurchase({
        zarPerUsdE4: header.data.rate,
        extraCostsZarCents: header.data.extraCostsZar,
        lines: parsedLines.map((p, i) => {
          const d = p.data!;
          return {
            productId: lines[i]!.productId,
            packs: d.packs,
            packSize: d.packSize ?? 1,
            looseUnits: d.looseUnits,
            unitCostZarCents: d.unitCostZar ?? 0,
          };
        }),
      });
    } catch {
      return null;
    }
  })();

  const update = (index: number, patch: Partial<LineDraft>) =>
    setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  const save = async () => {
    const lineErrors: Record<string, string> = {};
    parsedLines.forEach((p, i) => {
      if (!p.success) lineErrors[`line${i}`] = Object.values(fieldErrors(p.error))[0] ?? "";
    });
    const headErrors = header.success ? {} : fieldErrors(header.error);
    setErrors({ ...headErrors, ...lineErrors });
    if (!header.success || Object.keys(lineErrors).length > 0) return;
    if (lines.length === 0) return setSaveError("Add at least one product");

    setSaving(true);
    setSaveError(null);
    try {
      const input: PurchaseLineInput[] = parsedLines.map((p, i) => ({
        productId: lines[i]!.productId,
        packs: p.data!.packs,
        packSize: p.data!.packSize ?? 1,
        looseUnits: p.data!.looseUnits,
        unitCostZarCents: p.data!.unitCostZar ?? 0,
      }));
      await receiveStock(repo, writeContext(), {
        supplierId,
        purchasedOn: header.data.purchasedOn,
        zarPerUsdE4: header.data.rate,
        extraCostsZarCents: header.data.extraCostsZar,
        note: header.data.note,
        lines: input,
      });
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Receive stock" }} />

      {suppliers.length > 0 ? (
        <>
          <Text variant="label">Supplier</Text>
          <View style={styles.chips}>
            {suppliers.map((s) => {
              const on = s.id === supplierId;
              return (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSupplierId(on ? null : s.id)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text variant="label" tone={on ? "inverse" : "primary"}>
                    {s.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <Text variant="caption" tone="secondary">
          Tip: add your supplier under More → Suppliers to pick them here.
        </Text>
      )}

      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField
            label="Invoice date"
            value={purchasedOn}
            onChangeText={setPurchasedOn}
            error={errors.purchasedOn}
            placeholder="2026-12-13"
          />
        </View>
        <View style={styles.flex}>
          <TextField
            label="Rand per $1"
            value={rate}
            onChangeText={setRate}
            error={errors.rate}
            keyboardType="decimal-pad"
            hint="This purchase only"
          />
        </View>
      </View>

      <Text variant="label" tone="secondary">
        PRODUCTS (cost each, in rand)
      </Text>
      {lines.map((line, index) => {
        const planned = preview?.lines[index];
        return (
          <Card key={line.productId} style={styles.card}>
            <View style={styles.lineHead}>
              <Text variant="heading" style={styles.flex}>
                {line.name}
              </Text>
              <Button
                label="Remove"
                variant="ghost"
                onPress={() => setLines(lines.filter((_, i) => i !== index))}
              />
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>
                <TextField
                  label="Packs"
                  value={line.packs}
                  onChangeText={(packs) => update(index, { packs })}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.flex}>
                <TextField
                  label="Per pack"
                  value={line.packSize}
                  onChangeText={(packSize) => update(index, { packSize })}
                  keyboardType="number-pad"
                />
              </View>
              <View style={styles.flex}>
                <TextField
                  label="Loose"
                  value={line.looseUnits}
                  onChangeText={(looseUnits) => update(index, { looseUnits })}
                  keyboardType="number-pad"
                />
              </View>
            </View>
            <TextField
              label="Cost each (ZAR)"
              value={line.unitCostZar}
              onChangeText={(unitCostZar) => update(index, { unitCostZar })}
              keyboardType="decimal-pad"
            />
            {errors[`line${index}`] ? (
              <Banner tone="danger" title={errors[`line${index}`] ?? ""} />
            ) : null}
            {planned ? (
              <Text variant="caption" tone="secondary">
                {planned.units} units · {formatZar(planned.goodsZarCents)}
                {planned.allocatedExtraZarCents > 0
                  ? ` + ${formatZar(planned.allocatedExtraZarCents)} extras`
                  : ""}{" "}
                → {formatUsd(planned.landedUnitCostUsdCents)} each landed
              </Text>
            ) : null}
          </Card>
        );
      })}
      <Button label="+ Add product" variant="secondary" onPress={() => setPicking(true)} />

      <TextField
        label="Transport, duty and other costs (ZAR, optional)"
        value={extra}
        onChangeText={setExtra}
        error={errors.extraCostsZar}
        keyboardType="decimal-pad"
        hint="Shared across the products by value"
      />
      <TextField label="Note (optional)" value={note} onChangeText={setNote} />

      {preview && header.success ? (
        <Card style={styles.card}>
          <MoneyRow label="Goods" value={formatZar(preview.goodsTotalZarCents)} />
          {preview.extraCostsZarCents > 0 ? (
            <MoneyRow label="Extra costs" value={formatZar(preview.extraCostsZarCents)} />
          ) : null}
          <MoneyRow label="Total" value={formatZar(preview.landedTotalZarCents)} strong />
          <MoneyRow
            label={`In dollars at ${formatRate(header.data.rate)}`}
            value={formatUsd(zarToUsdCents(preview.landedTotalZarCents, header.data.rate))}
          />
          <Text variant="caption" tone="secondary">
            {preview.units} units into stock
          </Text>
        </Card>
      ) : null}
      {saveError ? <Banner tone="danger" title="Not saved" message={saveError} /> : null}
      <Button
        label={saving ? "Saving…" : "Receive stock"}
        size="large"
        disabled={saving || lines.length === 0}
        onPress={save}
      />

      <ProductPickerSheet
        visible={picking}
        products={products ?? []}
        exclude={new Set(lines.map((l) => l.productId))}
        onClose={() => setPicking(false)}
        onPick={(p) => {
          setLines([
            ...lines,
            {
              productId: p.id,
              name: p.variant ? `${p.name} (${p.variant})` : p.name,
              packs: "1",
              packSize: String(p.packSize),
              looseUnits: "",
              unitCostZar: p.listCostZarCents !== null ? formatCents(p.listCostZarCents) : "",
            },
          ]);
          setPicking(false);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
  card: { gap: space.sm },
  lineHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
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
});
