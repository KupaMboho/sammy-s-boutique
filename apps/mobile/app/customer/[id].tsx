import {
  ACCOUNT_KIND_LABELS,
  type CustomerFormInput,
  SALE_STATUS_LABELS,
  balanceMessage,
  customerFormSchema,
  fieldErrors,
  formatShortDate,
  formatUsd,
  harareDate,
} from "@sammys/core";
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { radius, space, tapTarget } from "@sammys/ui";
import { MoneyRow } from "../../components/MoneyRow";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Card } from "../../components/ui/Card";
import { Screen } from "../../components/ui/Screen";
import { Text } from "../../components/ui/Text";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { type Account, listAccounts } from "../../lib/accounts/accounts";
import {
  type CustomerSale,
  customerSales,
  loadCustomer,
  saveCustomer,
} from "../../lib/customers/customers";
import { sendWhatsAppText } from "../../lib/receipts/share";
import { loadBusiness } from "../../lib/sales/loadSale";

const EMPTY: CustomerFormInput = { name: "", phone: "", businessName: "", notes: "" };

/** A customer: details, what they owe, payments, and their history (`/customer/new` adds one). */
export default function CustomerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [form, setForm] = useState<CustomerFormInput>(EMPTY);
  const [editing, setEditing] = useState(isNew);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const [accounts, setAccounts] = useState<readonly Account[]>([]);
  const [history, setHistory] = useState<readonly CustomerSale[]>([]);

  const load = useCallback(async () => {
    if (isNew || !id) return;
    const [c, a, h] = await Promise.all([
      loadCustomer(repo, id),
      listAccounts(repo, { customerId: id }),
      customerSales(repo, id),
    ]);
    if (c) {
      setForm({
        name: c.name,
        phone: c.phone ?? "",
        businessName: c.businessName ?? "",
        notes: c.notes ?? "",
      });
    }
    setAccounts(a);
    setHistory(h);
  }, [repo, id, isNew]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const set = (key: keyof CustomerFormInput, value: string) => setForm({ ...form, [key]: value });

  const save = async () => {
    const parsed = customerFormSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    try {
      const savedId = await saveCustomer(
        repo,
        writeContext(),
        isNew ? null : (id ?? null),
        parsed.data,
      );
      if (isNew) {
        router.replace(`/customer/${savedId}`);
      } else {
        setEditing(false);
        setMessage({ tone: "info", text: "Saved" });
      }
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    }
  };

  const open = accounts.filter((a) =>
    a.kind === "layby" ? a.status === "open" : a.balanceCents > 0,
  );
  const owed = open.reduce((s, a) => s + Math.max(0, a.balanceCents), 0);
  const spent = history
    .filter((h) => h.status !== "voided" && h.status !== "cancelled")
    .reduce((s, h) => s + h.totalCents, 0);

  const shareBalance = async () => {
    try {
      const business = await loadBusiness(repo);
      const text = balanceMessage({
        customerName: form.name,
        businessName: business.name,
        items: open.map((a) => ({
          receiptNo: a.receiptNo,
          kind: a.kind,
          openedOn: harareDate(a.openedAt),
          totalCents: a.totalCents,
          paidCents: a.paidCents,
          balanceCents: a.balanceCents,
          dueDate: a.dueDate,
        })),
      });
      await sendWhatsAppText(text, form.phone.trim() || null);
    } catch (e) {
      setMessage({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <Screen>
      <Stack.Screen
        options={{ headerShown: true, title: isNew ? "New customer" : form.name || "Customer" }}
      />
      {message ? <Banner tone={message.tone} title={message.text} /> : null}

      {editing ? (
        <>
          <TextField
            label="Name"
            value={form.name}
            onChangeText={(t) => set("name", t)}
            error={errors.name}
            autoCapitalize="words"
          />
          <TextField
            label="WhatsApp number"
            value={form.phone}
            onChangeText={(t) => set("phone", t)}
            keyboardType="phone-pad"
            placeholder="0771 234 567"
          />
          <TextField
            label="Salon or business (optional)"
            value={form.businessName}
            onChangeText={(t) => set("businessName", t)}
          />
          <TextField
            label="Notes (optional)"
            value={form.notes}
            onChangeText={(t) => set("notes", t)}
            multiline
          />
          <Button label="Save" size="large" onPress={save} />
        </>
      ) : (
        <Card style={styles.group}>
          {[form.businessName, form.phone].filter(Boolean).length > 0 ? (
            <Text tone="secondary">
              {[form.businessName, form.phone].filter(Boolean).join(" · ")}
            </Text>
          ) : null}
          {form.notes ? <Text>{form.notes}</Text> : null}
          <MoneyRow label="Bought in total" value={formatUsd(spent)} />
          <MoneyRow label="Owes you" value={formatUsd(owed)} strong />
          <Button label="Edit details" variant="ghost" onPress={() => setEditing(true)} />
        </Card>
      )}

      {!isNew && open.length > 0 ? (
        <>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            STILL OPEN
          </Text>
          <Card style={styles.group}>
            {open.map((a) => (
              <Pressable
                key={a.saleId}
                accessibilityRole="button"
                onPress={() => router.push(`/sale/${a.saleId}`)}
                style={styles.openRow}
              >
                <MoneyRow
                  label={`${ACCOUNT_KIND_LABELS[a.kind]} ${a.receiptNo}`}
                  value={formatUsd(Math.max(0, a.balanceCents))}
                />
                <Text variant="caption" tone="secondary">
                  {formatShortDate(a.openedAt)} · paid {formatUsd(a.paidCents)} of{" "}
                  {formatUsd(a.totalCents)}
                  {a.dueDate ? ` · due ${a.dueDate}` : ""}
                </Text>
              </Pressable>
            ))}
            {owed > 0 ? (
              <Button
                label="Take a payment"
                onPress={() => router.push({ pathname: "/pay", params: { customerId: id } })}
              />
            ) : null}
            <Button label="Send balance on WhatsApp" variant="secondary" onPress={shareBalance} />
          </Card>
        </>
      ) : null}

      {!isNew && history.length > 0 ? (
        <>
          <Text variant="label" tone="secondary" accessibilityRole="header">
            HISTORY
          </Text>
          <Card style={styles.group}>
            {history.map((h) => (
              <Pressable
                key={h.id}
                accessibilityRole="button"
                onPress={() => router.push(`/sale/${h.id}`)}
                style={styles.openRow}
              >
                <MoneyRow
                  label={`${h.receiptNo} · ${formatShortDate(h.soldAt)}`}
                  value={formatUsd(h.totalCents)}
                />
                <View style={styles.tags}>
                  {h.kind !== "sale" ? (
                    <Text variant="caption" tone="secondary">
                      {ACCOUNT_KIND_LABELS[h.kind]}
                    </Text>
                  ) : null}
                  {h.status !== "completed" ? (
                    <Text variant="caption" tone="secondary">
                      {SALE_STATUS_LABELS[h.status]}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  openRow: {
    minHeight: tapTarget.min,
    justifyContent: "center",
    gap: space.xxs,
    borderRadius: radius.sm,
  },
  tags: { flexDirection: "row", gap: space.sm },
});
