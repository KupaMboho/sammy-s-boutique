import ebcLogo from "../assets/ebc-logo.png";
import { useEffect, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { safeImageDataUri } from "@sammys/core";
import { space, tapTarget } from "@sammys/ui/tokens";
import { useStaffSession } from "../lib/staffSession";
import { useStore } from "../lib/useStore";

/**
 * Shared-tablet unlock: pick who you are, enter your PIN, verified entirely
 * on-device (packages/core's verifyPin — no network call, works offline).
 * 56dp minimum tap targets per BRIEF §9.
 */
export function PinUnlockScreen() {
  // The tablet is provisioned to one branch by the time anyone unlocks it, so
  // this screen can wear that shop's mark rather than a bundled one. Device
  // setup still cannot — it runs before the tablet knows where it is.
  const store = useStore();
  const branchLogo = safeImageDataUri(store?.logo_data_uri);
  const { staffList, loadingStaffList, loadStaffList, unlock, lockoutRemainingMs } = useStaffSession();
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [lockTick, setLockTick] = useState(0);

  useEffect(() => {
    void loadStaffList();
  }, [loadStaffList]);

  // Recomputed each render; lockTick forces one when a cooldown expires so the
  // keypad re-enables itself instead of staying dead until something is tapped.
  void lockTick;
  const lockedOut = selectedStaffId !== null && lockoutRemainingMs(selectedStaffId) > 0;

  /**
   * PINs are 4-6 digits and the app never knows a given staff member's exact
   * length in advance (only the hash is synced, never the length) — so entry
   * can only be considered "done" one of two ways: the digit count hits the
   * hard max (6, nothing more to type), or the person explicitly confirms via
   * the checkmark (for a 4- or 5-digit PIN). Trying to verify at every digit
   * from 4 onward (the previous behaviour) meant a 5- or 6-digit PIN always
   * failed at least once on its own correct entry before the rest landed.
   */
  async function submitPin(candidate: string) {
    if (verifying || lockedOut || !selectedStaffId || candidate.length < 4) return;
    setError(null);
    setVerifying(true);
    const result = await unlock(selectedStaffId, candidate);
    setVerifying(false);
    if (!result.ok) {
      setError(result.error ?? "Incorrect PIN");
      setPin("");
      // Re-render once the cooldown expires so the keypad re-enables itself
      // rather than staying dead until the cashier taps something.
      const wait = lockoutRemainingMs(selectedStaffId);
      if (wait > 0) setTimeout(() => setLockTick((n) => n + 1), wait + 100);
    }
  }

  function handleDigit(digit: string) {
    if (verifying || lockedOut) return;
    setError(null);
    if (pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 6) void submitPin(next);
  }

  if (!selectedStaffId) {
    return (
      <View className="flex-1 items-center justify-center bg-neutral-50 p-lg">
        {/* This branch's own mark, falling back to the group's. Every device
            showed the EBC GOWNS image regardless of which shop it belonged to,
            so a Gown Factory till greeted its cashiers with another brand. */}
        <Image
          source={branchLogo === null ? ebcLogo : { uri: branchLogo }}
          style={{ width: 168, height: 50, marginBottom: space.md }}
          resizeMode="contain"
          accessibilityLabel={store?.trading_name ?? "EBC HOLDINGS"}
        />
        <Text className="text-lg font-semibold text-neutral-900">Who&rsquo;s ringing up?</Text>
        {loadingStaffList && <Text className="mt-md text-neutral-500">Loading staff...</Text>}
        {!loadingStaffList && staffList.length === 0 && (
          <Text className="mt-md text-center text-neutral-500">
            No staff found for this store yet. Add staff in the admin portal first.
          </Text>
        )}
        <View className="mt-lg flex-row flex-wrap justify-center gap-md">
          {staffList.map((staff) => (
            <Pressable
              key={staff.id}
              onPress={() => setSelectedStaffId(staff.id)}
              className="items-center justify-center rounded-lg bg-navy-500 px-lg active:bg-navy-600"
              style={{ minHeight: tapTarget.posPrimary, minWidth: 140 }}
            >
              <Text className="text-base font-medium text-white">{staff.full_name}</Text>
              <Text className="text-xs capitalize text-navy-100">{staff.role}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  }

  const selected = staffList.find((staff) => staff.id === selectedStaffId);

  return (
    <View className="flex-1 items-center justify-center bg-neutral-50 p-lg">
      <Text className="text-lg font-semibold text-neutral-900">{selected?.full_name}</Text>
      <Text className="mt-xs text-sm text-neutral-500">Enter your PIN</Text>

      <View className="mt-md flex-row gap-sm">
        {Array.from({ length: 6 }).map((_unused, index) => (
          <View
            key={index}
            className={
              "h-4 w-4 rounded-full border-2 " +
              (index < pin.length ? "border-navy-500 bg-navy-500" : "border-neutral-300")
            }
          />
        ))}
      </View>

      {verifying && <Text className="mt-md text-sm text-neutral-500">Verifying...</Text>}
      {!verifying && error && <Text className="mt-md text-sm text-danger-fg">{error}</Text>}

      <View className="mt-lg w-64 flex-row flex-wrap justify-center gap-sm" style={{ opacity: verifying || lockedOut ? 0.5 : 1 }}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "✓", "0", "⌫"].map((key, index) => {
          if (key === "✓") {
            // Confirms a 4- or 5-digit PIN — a 6-digit one auto-submits on its
            // own last digit (there's nothing more to type), so this is only
            // meaningful, and only enabled, before that point.
            const canConfirm = pin.length >= 4 && pin.length < 6 && !lockedOut;
            return (
              <Pressable
                key={index}
                disabled={verifying || lockedOut || !canConfirm}
                onPress={() => void submitPin(pin)}
                className="items-center justify-center rounded-full bg-white active:bg-neutral-100"
                style={{ width: 64, height: 64, opacity: canConfirm ? 1 : 0.3 }}
              >
                <Text className="text-xl font-medium text-success-fg">{key}</Text>
              </Pressable>
            );
          }
          return (
            <Pressable
              key={index}
              disabled={verifying || lockedOut}
              onPress={() => (key === "⌫" ? setPin(pin.slice(0, -1)) : handleDigit(key))}
              className="items-center justify-center rounded-full bg-white active:bg-neutral-100"
              style={{ width: 64, height: 64 }}
            >
              <Text className="text-xl font-medium text-neutral-900">{key}</Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable onPress={() => setSelectedStaffId(null)} className="mt-lg" style={{ minHeight: tapTarget.web }}>
        <Text className="text-sm text-navy-500">Not you? Switch user</Text>
      </Pressable>
    </View>
  );
}
