import { type DiscountInput, formatCents, parseAmountToCents, parsePercent } from "@sammys/core";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { space } from "@sammys/ui";
import { Sheet } from "./Sheet";
import { Button } from "./ui/Button";
import { Segmented } from "./ui/Segmented";
import { TextField } from "./ui/TextField";

type Kind = DiscountInput["kind"];

function initialText(discount: DiscountInput | null): string {
  if (!discount) return "";
  return discount.kind === "amount"
    ? formatCents(discount.amountCents)
    : String(discount.basisPoints / 100);
}

/** Amount ($) or percent (%) off, for one line or the whole cart. */
export function DiscountSheet({
  visible,
  title,
  current,
  onApply,
  onClose,
}: {
  readonly visible: boolean;
  readonly title: string;
  readonly current: DiscountInput | null;
  readonly onApply: (discount: DiscountInput | null) => void;
  readonly onClose: () => void;
}) {
  const [kind, setKind] = useState<Kind>(current?.kind ?? "amount");
  const [text, setText] = useState(initialText(current));
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (visible) {
      setKind(current?.kind ?? "amount");
      setText(initialText(current));
      setError(undefined);
    }
  }, [visible, current]);

  const apply = () => {
    if (text.trim() === "") {
      onApply(null);
      return;
    }
    if (kind === "percent") {
      const bp = parsePercent(text);
      if (bp === null) return setError("Enter a percentage from 0 to 100");
      onApply(bp === 0 ? null : { kind: "percent", basisPoints: bp });
      return;
    }
    try {
      const cents = parseAmountToCents(text);
      if (cents < 0) throw new Error("negative");
      onApply(cents === 0 ? null : { kind: "amount", amountCents: cents });
    } catch {
      setError("Enter an amount like 1.50");
    }
  };

  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <Segmented
        label="Discount type"
        value={kind}
        onChange={setKind}
        options={[
          { value: "amount", label: "$ off" },
          { value: "percent", label: "% off" },
        ]}
      />
      <TextField
        label={kind === "amount" ? "Amount off (USD)" : "Percent off"}
        value={text}
        onChangeText={(t) => {
          setText(t);
          setError(undefined);
        }}
        keyboardType="decimal-pad"
        placeholder={kind === "amount" ? "1.00" : "10"}
        error={error}
        autoFocus
        onSubmitEditing={apply}
      />
      <View style={styles.row}>
        {current ? (
          <Button
            label="Remove discount"
            variant="secondary"
            onPress={() => onApply(null)}
            style={styles.flex}
          />
        ) : null}
        <Button label="Apply" onPress={apply} style={styles.flex} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: space.sm },
  flex: { flex: 1 },
});
