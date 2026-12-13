import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import type { PermissionedAction } from "@sammys/core";
import { canPerform } from "@sammys/core";
import { Modal } from "./Modal";
import { useStaffSession } from "../lib/staffSession";

const ACTION_LABEL: Record<PermissionedAction, string> = {
  ring_up_sale: "ring up a sale",
  ring_up_hire: "ring up a hire",
  process_return: "process a return",
  void_line: "void this line",
  void_sale: "void this sale",
  refund: "process this refund",
  price_override: "override this price",
  discount_above_threshold: "apply this discount",
  stock_adjustment: "adjust stock",
  transfer_stock_out: "Send stock to another branch",
  deposit_forfeit: "forfeit this deposit",
  cancel_order: "cancel this order",
  shift_close_over_variance: "close with this variance",
  edit_store_settings: "edit store settings",
  edit_hire_policy: "edit the hire policy",
  edit_damage_fee_tiers: "edit damage fee tiers",
  manage_staff: "manage staff",
  manage_catalogue: "manage the catalogue",
};

/**
 * Every override writes an audit_log row with actor, reason and before/after
 * (BRIEF §5.3) — this is where "reason" gets captured, before the caller does
 * anything. If the person already active can perform the action themselves
 * (e.g. a manager voiding their own sale), this still requires a reason, just not
 * a second PIN — self-authorization isn't skipping the audit trail, only the
 * second signature.
 */
export function ManagerApprovalModal({
  action,
  onApproved,
  onCancel,
}: {
  readonly action: PermissionedAction;
  readonly onApproved: (approverStaffId: string, reason: string) => void;
  readonly onCancel: () => void;
}) {
  const { active, staffList, verifyStaffPin } = useStaffSession();
  const selfCanApprove = active ? canPerform(active.role, action) : false;

  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(selfCanApprove ? active!.id : null);
  const [pin, setPin] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const approvers = staffList.filter((staff) => canPerform(staff.role, action));

  async function handleSubmit() {
    setError(null);
    if (reason.trim().length === 0) {
      setError("A reason is required");
      return;
    }
    if (!selectedStaffId) {
      setError("Select who is authorizing this");
      return;
    }
    if (selfCanApprove && selectedStaffId === active!.id) {
      onApproved(active!.id, reason.trim());
      return;
    }
    setVerifying(true);
    const result = await verifyStaffPin(selectedStaffId, pin);
    setVerifying(false);
    if (!result.ok || !result.staff) {
      setError(result.error ?? "Incorrect PIN");
      return;
    }
    onApproved(result.staff.id, reason.trim());
  }

  return (
    <Modal title={`Authorize: ${ACTION_LABEL[action]}`} onClose={onCancel}>
      {approvers.length === 0 ? (
        <Text className="text-sm text-danger-fg">
          No staff member with permission to {ACTION_LABEL[action]} is set up on this device yet.
        </Text>
      ) : (
        <>
          {!selfCanApprove && (
            <>
              <Text className="text-sm font-medium text-neutral-700">Manager</Text>
              <View className="mt-xs flex-row flex-wrap gap-sm">
                {approvers.map((staff) => (
                  <Pressable
                    key={staff.id}
                    onPress={() => setSelectedStaffId(staff.id)}
                    className={`rounded-md px-md py-sm ${selectedStaffId === staff.id ? "bg-navy-500" : "bg-neutral-100"}`}
                    style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
                  >
                    <Text className={selectedStaffId === staff.id ? "text-white" : "text-neutral-700"}>
                      {staff.full_name}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text className="mt-md text-sm font-medium text-neutral-700">PIN</Text>
              <TextInput
                value={pin}
                onChangeText={setPin}
                secureTextEntry
                keyboardType="number-pad"
                maxLength={6}
                className="mt-xs rounded-md border border-neutral-300 px-sm py-sm text-2xl"
              />
            </>
          )}

          <Text className="mt-md text-sm font-medium text-neutral-700">Reason</Text>
          <TextInput
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. rang up wrong item"
            className="mt-xs rounded-md border border-neutral-300 px-sm py-sm"
          />

          {error && <Text className="mt-xs text-sm text-danger-fg">{error}</Text>}

          <Pressable
            disabled={verifying}
            onPress={() => void handleSubmit()}
            className="mt-lg items-center rounded-md bg-navy-500 py-md active:bg-navy-600"
            style={{ minHeight: tapTarget.pos, justifyContent: "center", opacity: verifying ? 0.6 : 1 }}
          >
            <Text className="text-base font-medium text-white">{verifying ? "Verifying..." : "Authorize"}</Text>
          </Pressable>
        </>
      )}
    </Modal>
  );
}
