import { StyleSheet, TextInput } from "react-native";
import { fontSize, radius, semantic, space, tapTarget } from "@sammys/ui";

export function SearchField({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (text: string) => void;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder="Search products"
      placeholderTextColor={semantic.textSecondary}
      accessibilityLabel="Search products"
      autoCorrect={false}
      clearButtonMode="while-editing"
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.border,
    backgroundColor: semantic.surface,
    fontSize: fontSize.base,
    color: semantic.textPrimary,
  },
});
