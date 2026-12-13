import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { NO_SALE_REASONS, type NoSaleReason } from "../lib/checkout/noSaleEvent";
import { Modal } from "./Modal";

/**
 * Captures why the drawer is being opened without a sale. One tap for the
 * common reasons; "Other" asks for a note rather than accepting a shrug,
 * since an unexplained drawer open is exactly the entry that matters at close.
 */
export function NoSaleModal({
  onConfirm,
  onClose,
}: {
  readonly onConfirm: (reason: NoSaleReason, note?: string) => void;
  readonly onClose: () => void;
}) {
  const [reason, setReason] = useState<NoSaleReason | null>(null);
  const [note, setNote] = useState("");

  const needsNote = reason === "other";
  const canConfirm = reason !== null && (!needsNote || note.trim().length > 0);

  return (
    <Modal title="Open drawer — no sale" onClose={onClose}>
      <Text className="text-sm text-neutral-600">
        Recorded against your name so the drawer can be reconciled at close.
      </Text>

      <View className="mt-md gap-sm">
        {NO_SALE_REASONS.map((option) => (
          <Pressable
            key={option.key}
            onPress={() => setReason(option.key)}
            className={`rounded-md border px-md ${reason === option.key ? "border-navy-500 bg-navy-500" : "border-neutral-300"}`}
            style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
          >
            <Text
              className={`text-base font-medium ${reason === option.key ? "text-white" : "text-neutral-700"}`}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {needsNote && (
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="What was it for?"
          autoFocus
          className="mt-md rounded-md border border-neutral-300 px-sm text-base"
          style={{ minHeight: tapTarget.web }}
        />
      )}

      <Pressable
        onPress={() => reason && onConfirm(reason, note)}
        disabled={!canConfirm}
        className="mt-lg items-center rounded-md bg-navy-500 active:bg-navy-600 disabled:opacity-40"
        style={{ minHeight: tapTarget.posPrimary, justifyContent: "center" }}
      >
        <Text className="text-base font-medium text-white">Record</Text>
      </Pressable>
    </Modal>
  );
}
