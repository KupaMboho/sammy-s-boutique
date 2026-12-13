import { type SupplierFormInput, fieldErrors, supplierFormSchema } from "@sammys/core";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Screen } from "../../components/ui/Screen";
import { TextField } from "../../components/ui/TextField";
import { useApp } from "../../lib/AppProvider";
import { loadSupplier, saveSupplier } from "../../lib/suppliers/suppliers";

const EMPTY: SupplierFormInput = { name: "", country: "", contactName: "", phone: "", notes: "" };

/** Add (`/supplier/new`) or edit a supplier. */
export default function SupplierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === "new";
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [form, setForm] = useState<SupplierFormInput>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (isNew || !id) return;
    loadSupplier(repo, id).then((s) => {
      if (s)
        setForm({
          name: s.name,
          country: s.country ?? "",
          contactName: s.contactName ?? "",
          phone: s.phone ?? "",
          notes: s.notes ?? "",
        });
    });
  }, [repo, id, isNew]);

  const set = (key: keyof SupplierFormInput, value: string) => setForm({ ...form, [key]: value });

  const save = async () => {
    const parsed = supplierFormSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    try {
      await saveSupplier(repo, writeContext(), isNew ? null : (id ?? null), parsed.data);
      router.back();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: isNew ? "New supplier" : "Supplier" }} />
      <TextField
        label="Name"
        value={form.name}
        onChangeText={(t) => set("name", t)}
        error={errors.name}
        autoCapitalize="words"
      />
      <TextField label="Country" value={form.country} onChangeText={(t) => set("country", t)} />
      <TextField
        label="Contact person"
        value={form.contactName}
        onChangeText={(t) => set("contactName", t)}
        autoCapitalize="words"
      />
      <TextField
        label="WhatsApp number"
        value={form.phone}
        onChangeText={(t) => set("phone", t)}
        keyboardType="phone-pad"
        placeholder="+27 82 123 4567"
        hint="With the country code, so the order list goes straight to them"
      />
      <TextField label="Notes" value={form.notes} onChangeText={(t) => set("notes", t)} multiline />
      {saveError ? <Banner tone="danger" title={saveError} /> : null}
      <Button label="Save" size="large" onPress={save} />
    </Screen>
  );
}
