import { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { fontSize, fontWeight, initialTile, radius } from "@sammys/ui";
import { localImageUri } from "../lib/products/imageFiles";
import { useSync } from "../lib/sync/SyncProvider";
import { Text } from "./ui/Text";

interface Props {
  readonly name: string;
  readonly imageId: string | null;
  readonly size?: number;
}

/**
 * A product's picture, or its coloured initial tile when it has none or the
 * picture has not downloaded yet (ADR-021). Decorative: the name is always
 * written next to it, so screen readers skip it.
 */
export function ProductThumb({ name, imageId, size = 56 }: Props) {
  const { dataVersion } = useSync();
  const [failed, setFailed] = useState(false);
  // A sync may have just downloaded the picture: try again.
  useEffect(() => setFailed(false), [imageId, dataVersion]);

  const box = { width: size, height: size };
  if (imageId && !failed) {
    let uri: string | null = null;
    try {
      uri = localImageUri(imageId);
    } catch {
      uri = null;
    }
    if (uri) {
      return (
        <Image
          key={`${imageId}-${dataVersion}`}
          source={{ uri }}
          style={[styles.box, box]}
          onError={() => setFailed(true)}
          accessible={false}
          importantForAccessibility="no"
        />
      );
    }
  }
  const tile = initialTile(name);
  return (
    <View
      style={[styles.box, styles.tile, box, { backgroundColor: tile.bg }]}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      <Text
        style={[
          styles.letter,
          { color: tile.fg, fontSize: size >= 80 ? fontSize["4xl"] : fontSize["2xl"] },
        ]}
      >
        {tile.letter}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.md, overflow: "hidden" },
  tile: { alignItems: "center", justifyContent: "center" },
  letter: { fontWeight: fontWeight.bold },
});
