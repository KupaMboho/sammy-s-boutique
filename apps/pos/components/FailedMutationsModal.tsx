import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import {
  type FailedMutation,
  discardFailedMutation,
  isLikelyTransient,
  loadFailedMutations,
  retryFailedMutation,
} from "../lib/sync/failedMutations";
import { FormScreen } from "./ListScreen";

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

/** Read-only view of outbox rows that gave up retrying (see lib/sync/failedMutations.ts). */
export function FailedMutationsModal({ onClose }: { readonly onClose: () => void }) {
  const [mutations, setMutations] = useState<readonly FailedMutation[] | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  useEffect(() => {
    void loadFailedMutations().then(setMutations);
  }, []);

  async function handleRetry(id: string) {
    setRetryingId(id);
    try {
      await retryFailedMutation(id);
      setMutations((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
    } finally {
      setRetryingId(null);
    }
  }

  async function handleDiscard(id: string) {
    setRetryingId(id);
    try {
      await discardFailedMutation(id);
      setMutations((prev) => (prev ? prev.filter((m) => m.id !== id) : prev));
    } finally {
      setRetryingId(null);
    }
  }

  return (
    <FormScreen title="Needs attention" onClose={onClose}>
      <Text className="mb-md text-sm text-neutral-600">
        These local changes tried repeatedly and gave up — they never reached the server. Nothing is lost (they're
        still on this device), but someone should check what happened.
      </Text>

      {mutations === null && <Text className="text-sm text-neutral-500">Loading...</Text>}

      {mutations !== null && mutations.length === 0 && (
        <Text className="text-sm text-neutral-500">Nothing failed — this shouldn't be reachable right now.</Text>
      )}

      {mutations !== null && mutations.length > 0 && (
        <View className="gap-sm">
          {mutations.map((m) => (
            <View key={m.id} className="rounded-md border border-danger-border bg-danger-bg px-md py-sm">
              <Text className="text-sm font-medium text-neutral-900">
                {m.table} · {m.op}
              </Text>
              <Text className="mt-xs text-xs text-neutral-600">
                {m.attempts} attempt{m.attempts === 1 ? "" : "s"} · last tried {formatDateTime(m.lastAttemptAt)}
              </Text>
              {m.lastError && <Text className="mt-xs text-xs text-danger-fg">{m.lastError}</Text>}
              {isLikelyTransient(m.lastError) ? (
                <Pressable
                  onPress={() => void handleRetry(m.id)}
                  disabled={retryingId === m.id}
                  className="mt-sm items-center self-start rounded-md bg-navy-500 px-md py-xs active:bg-navy-600 disabled:opacity-60"
                  style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                >
                  <Text className="text-xs font-medium text-white">
                    {retryingId === m.id ? "Retrying..." : "Retry now"}
                  </Text>
                </Pressable>
              ) : (
                // Not a network-looking error, so no prominent one-tap retry —
                // but once a person has actually diagnosed and fixed the real
                // cause (e.g. a server-side bug), they need a way to recover
                // this data too, not a permanent dead end.
                <View className="mt-sm flex-row items-center gap-md">
                  <Pressable
                    onPress={() => void handleRetry(m.id)}
                    disabled={retryingId === m.id}
                    style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                  >
                    <Text className="text-xs font-medium text-neutral-500 underline">
                      {retryingId === m.id ? "Working..." : "Force retry (only if you've confirmed this is fixed)"}
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleDiscard(m.id)}
                    disabled={retryingId === m.id}
                    style={{ minHeight: tapTarget.web, justifyContent: "center" }}
                  >
                    <Text className="text-xs font-medium text-danger-fg underline">Discard</Text>
                  </Pressable>
                </View>
              )}
            </View>
          ))}
        </View>
      )}
    </FormScreen>
  );
}
