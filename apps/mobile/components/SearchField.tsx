import { StyleSheet, TextInput } from "react-native";
import { fontSize, radius, semantic, space, tapTarget } from "@sammys/ui";

export function SearchField({
  value,
  onChange,
  placeholder = "Search products",
}: {
  readonly value: string;
  readonly onChange: (text: string) => void;
  readonly placeholder?: string;
}) {
  return (
    <TextInput
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={semantic.textSecondary}
      accessibilityLabel={placeholder}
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
