import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { formatZar } from "@sammys/core";
import { FormScreen } from "./ListScreen";
import { TransactionDetailModal, type TransactionSummary } from "./TransactionDetailModal";
import { getDb } from "../lib/db";

export function RecentSalesModal({ shiftId, onClose }: { readonly shiftId: string; readonly onClose: () => void }) {
  const [transactions, setTransactions] = useState<readonly TransactionSummary[] | null>(null);
  const [selected, setSelected] = useState<TransactionSummary | null>(null);

  async function reload() {
    const db = await getDb();
    const rows = await db.getAllAsync<TransactionSummary>(
      `select t.id, t.device_reference, t.type, t.total_cents, t.occurred_at,
              (exists(select 1 from transactions v where v.reverses_transaction_id = t.id and v.type = 'void')) as is_voided
       from transactions t
       where t.shift_id = $shiftId and t.type in ('sale', 'void')
       order by t.occurred_at desc
       limit 100`,
      { $shiftId: shiftId },
    );
    setTransactions(rows);
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <FormScreen title="This shift's sales" onClose={onClose}>
        {transactions === null ? (
          <Text className="text-sm text-neutral-500">Loading...</Text>
        ) : transactions.length === 0 ? (
          <Text className="text-sm text-neutral-500">No sales yet this shift.</Text>
        ) : (
          <View className="gap-xs">
            {transactions.map((txn) => (
              <Pressable
                key={txn.id}
                onPress={() => setSelected(txn)}
                className="flex-row items-center justify-between rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
                style={{ minHeight: tapTarget.pos }}
              >
                <View>
                  <Text className="text-sm font-medium text-neutral-900">{txn.device_reference}</Text>
                  <Text className="text-xs text-neutral-500">
                    {new Date(txn.occurred_at).toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg" })}
                    {txn.type === "void" && " — void"}
                    {txn.is_voided === 1 && " — voided"}
                  </Text>
                </View>
                <Text className="text-sm font-semibold text-neutral-900">{formatZar(txn.total_cents)}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </FormScreen>

      {selected && (
        <TransactionDetailModal
          transaction={selected}
          shiftId={shiftId}
          onClose={() => setSelected(null)}
          onChanged={() => {
            setSelected(null);
            void reload();
          }}
        />
      )}
    </>
  );
}
