import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type TenderEntry,
  formatCents,
  formatUsd,
  parseAmountToCents,
  quickCashOptions,
  settleTenders,
} from "@sammys/core";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colour, radius, semantic, space, tapTarget } from "@sammys/ui";
import { MoneyRow } from "../components/MoneyRow";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { useCart } from "../lib/cart/CartProvider";
import { completeSale } from "../lib/sales/completeSale";

type Amounts = Partial<Record<PaymentMethod, string>>;

function toCents(text: string | undefined): number | null {
  if (!text || text.trim() === "") return 0;
  try {
    const cents = parseAmountToCents(text);
    return cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}

/**
 * Payment. One method is one tap: "Cash" with a quick-cash note, or "EcoCash"
 * for the full amount. A split is just two amounts; cash always covers the rest
 * and is the only method that gives change.
 */
export default function CheckoutScreen() {
  const { repo, writeContext } = useApp();
  const { cart, totals, dispatch } = useCart();
  const router = useRouter();
  const [methods, setMethods] = useState<readonly PaymentMethod[]>(["cash"]);
  const [amounts, setAmounts] = useState<Amounts>({});
  const [reference, setReference] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const due = totals.totalCents;
  const parsed = methods.map((m) => [m, toCents(amounts[m])] as const);
  const badField = parsed.find(([, c]) => c === null)?.[0];
  const tenders: TenderEntry[] = parsed.map(([method, cents]) => ({
    method,
    amountCents: cents ?? 0,
    reference: method === "cash" ? null : reference,
  }));
  const settlement = badField ? null : settleTenders(due, tenders);
  const nonCash = tenders.filter((t) => t.method !== "cash").reduce((s, t) => s + t.amountCents, 0);
  const cashDue = Math.max(due - nonCash, 0);

  const toggle = (method: PaymentMethod) => {
    setSaveError(null);
    if (methods.includes(method)) {
      if (methods.length === 1) return;
      setMethods(methods.filter((m) => m !== method));
      setAmounts({ ...amounts, [method]: undefined });
      return;
    }
    // Adding a non-cash method pre-fills what is still owed.
    const owing = Math.max(due - tenders.reduce((s, t) => s + t.amountCents, 0), 0);
    setMethods([...methods, method]);
    if (method !== "cash" && owing > 0) {
      setAmounts({ ...amounts, [method]: formatCents(owing) });
    }
  };

  const onlyMethod = (method: PaymentMethod) => {
    setSaveError(null);
    setMethods([method]);
    setAmounts(method === "cash" ? {} : { [method]: formatCents(due) });
  };

  const complete = async () => {
    if (!settlement?.ok || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const done = await completeSale(repo, writeContext(), {
        lines: cart.items.map((i) => ({
          productId: i.productId,
          name: i.name,
          qty: i.qty,
          unitPriceCents: i.unitPriceCents,
          multiBuy: i.multiBuy,
          lineDiscount: i.lineDiscount,
        })),
        cartDiscount: cart.cartDiscount,
        customerId: cart.customer?.id ?? null,
        locationNote: cart.locationNote,
        tenders,
      });
      dispatch({ type: "clear" });
      router.dismissAll();
      router.push({ pathname: "/receipt/[id]", params: { id: done.saleId } });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };

  if (cart.items.length === 0 && !saving) {
    return (
      <Screen title="Payment">
        <Text tone="secondary">The cart is empty.</Text>
        <Button label="Back to selling" onPress={() => router.back()} />
      </Screen>
    );
  }

  let status: { tone: "warning" | "danger" | "info"; text: string } | null = null;
  if (badField) {
    status = {
      tone: "danger",
      text: `${PAYMENT_METHOD_LABELS[badField]}: enter an amount like 5.00`,
    };
  } else if (settlement && !settlement.ok) {
    if (settlement.reason === "underpaid")
      status = { tone: "warning", text: `Still owed: ${formatUsd(settlement.shortfallCents)}` };
    if (settlement.reason === "non_cash_overpaid")
      status = {
        tone: "danger",
        text: `${formatUsd(settlement.excessCents)} too much. Only cash gives change.`,
      };
    if (settlement.reason === "cash_not_needed")
      status = { tone: "danger", text: "The other payments already cover it. Remove the cash." };
  }

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Payment" }} />
      <Card style={styles.due}>
        <Text tone="secondary">Amount due</Text>
        <Text variant="display">{formatUsd(due)}</Text>
        {cart.customer ? <Text tone="secondary">For {cart.customer.name}</Text> : null}
      </Card>

      <Text variant="label" tone="secondary">
        PAID WITH (tap to add a split)
      </Text>
      <View style={styles.methods}>
        {PAYMENT_METHODS.map((method) => {
          const on = methods.includes(method);
          return (
            <Pressable
              key={method}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityHint="Long press to pay with this only"
              onPress={() => toggle(method)}
              onLongPress={() => onlyMethod(method)}
              style={[styles.method, on && styles.methodOn]}
            >
              <Text variant="label" tone={on ? "inverse" : "primary"}>
                {PAYMENT_METHOD_LABELS[method]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {methods
        .filter((m) => m !== "cash")
        .map((method) => (
          <TextField
            key={method}
            label={`${PAYMENT_METHOD_LABELS[method]} amount`}
            value={amounts[method] ?? ""}
            onChangeText={(t) => setAmounts({ ...amounts, [method]: t })}
            keyboardType="decimal-pad"
            placeholder={formatCents(due)}
          />
        ))}
      {methods.some((m) => m !== "cash") ? (
        <TextField
          label="Reference (optional)"
          value={reference}
          onChangeText={setReference}
          placeholder="EcoCash or transfer reference"
          autoCapitalize="characters"
        />
      ) : null}

      {methods.includes("cash") ? (
        <View style={styles.cash}>
          <TextField
            label={`Cash received (${formatUsd(cashDue)} due in cash)`}
            value={amounts.cash ?? ""}
            onChangeText={(t) => setAmounts({ ...amounts, cash: t })}
            keyboardType="decimal-pad"
            placeholder={formatCents(cashDue)}
          />
          <View style={styles.quick}>
            {quickCashOptions(cashDue).map((cents, index) => (
              <Button
                key={cents}
                label={index === 0 ? `Exact ${formatUsd(cents)}` : formatUsd(cents)}
                variant="secondary"
                onPress={() => setAmounts({ ...amounts, cash: formatCents(cents) })}
                style={styles.quickButton}
              />
            ))}
          </View>
        </View>
      ) : null}

      {status ? <Banner tone={status.tone} title={status.text} /> : null}
      {settlement?.ok ? (
        <Card style={settlement.changeCents > 0 ? styles.change : undefined}>
          {settlement.changeCents > 0 ? (
            <>
              <Text style={styles.changeText}>Change to give</Text>
              <Text variant="display" style={styles.changeText}>
                {formatUsd(settlement.changeCents)}
              </Text>
            </>
          ) : (
            <MoneyRow label="Paid in full" value={formatUsd(due)} strong />
          )}
        </Card>
      ) : null}
      {saveError ? (
        <Banner tone="danger" title="The sale was not saved" message={saveError} />
      ) : null}

      <Button
        label={saving ? "Saving…" : "Complete sale"}
        size="large"
        disabled={!settlement?.ok || saving}
        onPress={complete}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  due: { alignItems: "center", gap: space.xs },
  methods: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  method: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: semantic.secondary,
    backgroundColor: semantic.background,
  },
  methodOn: { backgroundColor: semantic.secondary },
  cash: { gap: space.sm },
  quick: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  quickButton: { flexGrow: 1 },
  change: {
    alignItems: "center",
    backgroundColor: colour.success.bg,
    borderColor: colour.success.border,
  },
  changeText: { color: colour.success.fg },
});
