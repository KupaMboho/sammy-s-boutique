import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Banner } from "../components/ui/Banner";
import { Button } from "../components/ui/Button";
import { Screen } from "../components/ui/Screen";
import { Text } from "../components/ui/Text";
import { TextField } from "../components/ui/TextField";
import { useApp } from "../lib/AppProvider";
import { loadBusiness, saveBusiness } from "../lib/settings/receiptSettings";

/** What the top and bottom of every receipt say. */
export default function ReceiptSettingsScreen() {
  const { repo, writeContext } = useApp();
  const router = useRouter();
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [phone, setPhone] = useState("");
  const [footer, setFooter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    loadBusiness(repo).then((b) => {
      setName(b.name);
      setTagline(b.tagline ?? "");
      setPhone(b.phone ?? "");
      setFooter(b.footer ?? "");
      setLoaded(true);
    });
  }, [repo]);

  const save = async () => {
    try {
      await saveBusiness(repo, writeContext(), { name, tagline, phone, footer });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: "Receipt details" }} />
      <Text tone="secondary">Shown on every receipt, PDF and WhatsApp.</Text>
      <TextField label="Business name" value={name} onChangeText={setName} />
      <TextField label="Tagline" value={tagline} onChangeText={setTagline} />
      <TextField
        label="Phone"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        placeholder="0771 234 567"
      />
      <TextField label="Thank-you line" value={footer} onChangeText={setFooter} multiline />
      {error ? <Banner tone="danger" title={error} /> : null}
      <Button label="Save" size="large" disabled={!loaded} onPress={save} />
    </Screen>
  );
}
