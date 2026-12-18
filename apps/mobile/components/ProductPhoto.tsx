import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { useApp } from "../lib/AppProvider";
import { type PhotoSource, captureProductImage } from "../lib/products/imageFiles";
import { productImageId, setProductImage } from "../lib/products/productImage";
import { ProductThumb } from "./ProductThumb";
import { Banner } from "./ui/Banner";
import { Button } from "./ui/Button";
import { Text } from "./ui/Text";

interface Props {
  readonly productId: string;
  readonly name: string;
}

/**
 * The product's photo with take / choose / remove buttons (ADR-021). A change is
 * saved straight away and uploads with the next backup.
 */
export function ProductPhoto({ productId, name }: Props) {
  const { repo, writeContext } = useApp();
  const [imageId, setImageId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    productImageId(repo, productId)
      .then(setImageId)
      .catch(() => setImageId(null));
  }, [repo, productId]);

  const pick = async (source: PhotoSource) => {
    setBusy(true);
    setError(null);
    try {
      const ctx = writeContext();
      const picked = await captureProductImage(source, ctx.newId);
      if (picked) {
        await setProductImage(repo, ctx, productId, picked);
        setImageId(picked);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await setProductImage(repo, writeContext(), productId, null);
      setImageId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <Text variant="label">Photo</Text>
      <View style={styles.row}>
        <ProductThumb name={name || "?"} imageId={imageId} size={96} />
        <View style={styles.buttons}>
          <Button
            label="Take photo"
            variant="secondary"
            disabled={busy}
            onPress={() => pick("camera")}
          />
          <Button
            label="Choose from phone"
            variant="secondary"
            disabled={busy}
            onPress={() => pick("library")}
          />
          {imageId ? (
            <Button label="Remove photo" variant="ghost" disabled={busy} onPress={remove} />
          ) : null}
        </View>
      </View>
      {error ? <Banner tone="danger" title="Photo not saved" message={error} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  row: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
  buttons: { flex: 1, gap: space.sm },
});
