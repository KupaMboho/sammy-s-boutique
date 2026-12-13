import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useSyncStatus } from "../lib/sync/SyncProvider";
import { FailedMutationsModal } from "./FailedMutationsModal";

/**
 * Persistent, unmissable — BRIEF §5.2's own words. Colour is never the only signal
 * (icon glyph + label always both present), and offline is styled as its own
 * first-class state, not a red error banner (BRIEF §9).
 *
 * pendingCount ("still trying") and failedCount ("gave up, a human must look")
 * are shown as two distinct badges — a mutation that exhausted its retry
 * budget used to be invisible here, indistinguishable from one that had
 * already synced.
 */
export function SyncStatusIndicator() {
  const status = useSyncStatus();
  const [showingFailed, setShowingFailed] = useState(false);

  const { glyph, label, className } = describe(status);

  return (
    <>
      <View className={`flex-row items-center gap-xs rounded-full px-sm py-xs ${className}`}>
        <Text className="text-xs">{glyph}</Text>
        <Text className="text-xs font-medium">{label}</Text>
        {status.pendingCount > 0 && (
          <Text className="text-xs font-semibold">
            ({status.pendingCount} pending)
          </Text>
        )}
        {status.failedCount > 0 && (
          <Pressable onPress={() => setShowingFailed(true)} style={{ minHeight: 24, justifyContent: "center" }}>
            <Text className="text-xs font-semibold text-danger-fg underline">
              ⚠ {status.failedCount} need{status.failedCount === 1 ? "s" : ""} attention
            </Text>
          </Pressable>
        )}
      </View>

      {showingFailed && <FailedMutationsModal onClose={() => setShowingFailed(false)} />}
    </>
  );
}

function describe(status: ReturnType<typeof useSyncStatus>): {
  glyph: string;
  label: string;
  className: string;
} {
  if (status.phase === "offline") {
    return { glyph: "○", label: "Offline", className: "bg-offline-bg text-offline-fg" };
  }
  if (status.phase === "syncing") {
    return { glyph: "↻", label: "Syncing", className: "bg-info-bg text-info-fg" };
  }
  if (status.lastError) {
    return { glyph: "⚠", label: "Sync issue", className: "bg-warning-bg text-warning-fg" };
  }
  return { glyph: "●", label: "Synced", className: "bg-success-bg text-success-fg" };
}
