import { useRef } from "react";
import "react-native-get-random-values";
import { useEffect, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { v7 as uuidv7 } from "uuid";
import { getDb } from "../lib/db";
import { writeLocal } from "../lib/sync/writeLocal";
import { FormScreen } from "./ListScreen";

export interface SelectedCustomer {
  readonly id: string;
  readonly fullName: string;
  /** Doubles as the WhatsApp number for sending a receipt. */
  readonly phone: string;
  readonly email: string | null;
  /** Drives institution pricing at checkout (ADR-016) — null for a walk-in. */
  readonly institutionId: string | null;
  /** Named so checkout can say whose rate it applied, not just that it did. */
  readonly institutionName: string | null;
}

interface CustomerRow {
  id: string;
  full_name: string;
  phone: string;
  email: string | null;
  institution_id: string | null;
  institution_name: string | null;
}

/**
 * Phone-first search (CLAUDE.md: "phone number is the primary lookup key" — it's
 * what a customer remembers) against the local customers table, with an inline
 * "add new customer" fallback so a cashier never has to leave checkout to create
 * one (BRIEF §7.1). Both read and write are entirely local — works with the
 * network off.
 */
export function CustomerPickerModal({
  storeId,
  onSelect,
  onClose,
}: {
  readonly storeId: string;
  readonly onSelect: (customer: SelectedCustomer) => void;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<readonly CustomerRow[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function search() {
      const q = query.trim();
      if (q.length === 0) {
        setResults([]);
        return;
      }
      try {
        const db = await getDb();
        const rows = await db.getAllAsync<CustomerRow>(
          // Left join: a walk-in has no institution, and an inner join would
          // hide every one of them from search — which is most customers.
          `select c.id, c.full_name, c.phone, c.email, c.institution_id,
                  i.name as institution_name
           from customers c
           left join institutions i on i.id = c.institution_id
           where c.phone like $q or c.full_name like $q
           order by c.full_name limit 20`,
          { $q: `%${q}%` },
        );
        if (!cancelled) setResults(rows);
      } catch {
        // A failed search reads as "no match" — the already-correct degraded
        // state — rather than an unhandled rejection freezing results silently.
        if (!cancelled) setResults([]);
      }
    }
    void search();
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <FormScreen title="Find customer" onClose={onClose}>
      {adding ? (
        <NewCustomerForm
          storeId={storeId}
          initialPhone={/^\d[\d\s]*$/.test(query) ? query.trim() : ""}
          onCreated={onSelect}
          onCancel={() => setAdding(false)}
        />
      ) : (
        <>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by phone or name"
            keyboardType="default"
            autoFocus
            className="rounded-md border border-neutral-300 px-sm py-sm text-base"
            style={{ minHeight: tapTarget.web }}
          />

          <View className="mt-md gap-xs">
            {results.map((customer) => (
              <Pressable
                key={customer.id}
                onPress={() =>
                  onSelect({
                    id: customer.id,
                    fullName: customer.full_name,
                    phone: customer.phone,
                    email: customer.email,
                    institutionId: customer.institution_id,
                    institutionName: customer.institution_name,
                  })
                }
                className="rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
                style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
              >
                <Text className="text-sm font-medium text-neutral-900">{customer.full_name}</Text>
                <Text className="text-xs text-neutral-500">{customer.phone}</Text>
              </Pressable>
            ))}
            {query.trim().length > 0 && results.length === 0 && (
              <Text className="text-sm text-neutral-500">No match for "{query.trim()}".</Text>
            )}
          </View>

          <Pressable
            onPress={() => setAdding(true)}
            className="mt-lg items-center rounded-md bg-navy-500 py-sm active:bg-navy-600"
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text className="text-base font-medium text-white">Add new customer</Text>
          </Pressable>
        </>
      )}
    </FormScreen>
  );
}

function NewCustomerForm({
  storeId,
  initialPhone,
  onCreated,
  onCancel,
}: {
  readonly storeId: string;
  readonly initialPhone: string;
  readonly onCreated: (customer: SelectedCustomer) => void;
  readonly onCancel: () => void;
}) {
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState(initialPhone);
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  // Synchronous re-entrancy guard. `disabled={saving}` is React state and is not
  // visible within the same tick, so two fast taps both pass it — which on a
  // money path means the write happens twice. A ref flips immediately.
  const inFlight = useRef(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (fullName.trim().length === 0 || phone.trim().length === 0) {
      setError("Name and phone are both required");
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      const now = new Date().toISOString();
      const id = uuidv7();
      const trimmedEmail = email.trim();
      await writeLocal("customers", "insert", {
        id,
        store_id: storeId,
        full_name: fullName.trim(),
        phone: phone.trim(),
        email: trimmedEmail.length > 0 ? trimmedEmail : null,
        created_at: now,
        updated_at: now,
      });
      onCreated({
        id,
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: trimmedEmail.length > 0 ? trimmedEmail : null,
        // A customer created at the counter is a walk-in. Attaching them to
        // an institution is an admin decision with pricing consequences, not
        // something to guess mid-sale.
        institutionId: null,
        institutionName: null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this customer");
    } finally {
      setSaving(false);
      inFlight.current = false;
    }
  }

  return (
    <View>
      <Text className="text-sm font-medium text-neutral-700">Name</Text>
      <TextInput
        value={fullName}
        onChangeText={setFullName}
        autoFocus
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />

      <Text className="mt-md text-sm font-medium text-neutral-700">Phone</Text>
      <TextInput
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />

      <Text className="mt-md text-sm font-medium text-neutral-700">
        Email <Text className="text-neutral-400">(optional — for emailing the receipt)</Text>
      </Text>
      <TextInput
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />

      {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}

      <View className="mt-lg flex-row gap-sm">
        <Pressable
          onPress={onCancel}
          className="flex-1 items-center rounded-md border border-neutral-300 py-sm"
          style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-neutral-700">Back</Text>
        </Pressable>
        <Pressable
          onPress={() => void handleSave()}
          disabled={saving}
          className="flex-1 items-center rounded-md bg-navy-500 py-sm active:bg-navy-600 disabled:opacity-60"
          style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
        >
          <Text className="text-sm font-medium text-white">{saving ? "Saving..." : "Save customer"}</Text>
        </Pressable>
      </View>
    </View>
  );
}
