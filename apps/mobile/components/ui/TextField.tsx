import { StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { colour, fontSize, radius, semantic, space, tapTarget } from "@sammys/ui";
import { Text } from "./Text";

interface Props extends Omit<TextInputProps, "style"> {
  readonly label: string;
  readonly error?: string | undefined;
  readonly hint?: string | undefined;
}

/** A labelled input. Errors are text under the field, never colour alone. */
export function TextField({ label, error, hint, ...input }: Props) {
  return (
    <View style={styles.wrap}>
      <Text variant="label">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={semantic.textSecondary}
        {...input}
        style={[
          styles.input,
          input.multiline && styles.multiline,
          error ? styles.inputError : null,
        ]}
      />
      {error ? (
        <Text variant="caption" style={styles.error}>
          {error}
        </Text>
      ) : hint ? (
        <Text variant="caption" tone="secondary">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  input: {
    minHeight: tapTarget.min,
    paddingHorizontal: space.md,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: semantic.borderStrong,
    backgroundColor: semantic.background,
    fontSize: fontSize.lg,
    color: semantic.textPrimary,
  },
  multiline: { minHeight: tapTarget.primary, paddingVertical: space.sm, textAlignVertical: "top" },
  inputError: { borderColor: colour.danger.solid, borderWidth: 2 },
  error: { color: colour.danger.fg },
});
