import "../global.css";
import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { DeviceAuthProvider, useDeviceAuth } from "../lib/deviceAuth";
import { StaffSessionProvider, useStaffSession } from "../lib/staffSession";
import { SyncProvider, useSyncStatus } from "../lib/sync/SyncProvider";
import { useThisDevice } from "../lib/useThisDevice";
import { DeviceSetupScreen } from "../components/DeviceSetupScreen";
import { PinUnlockScreen } from "../components/PinUnlockScreen";
import { ErrorBoundary } from "../components/ErrorBoundary";

export default function RootLayout() {
  return (
    <ErrorBoundary>
      {/* Required by react-native-safe-area-context: nothing below can read an
          inset without it. The app previously used React Native's own
          SafeAreaView, which is an iOS-only component and does nothing at all
          on Android — so the sell screen drew under the status bar. */}
      <SafeAreaProvider>
        <DeviceAuthProvider>
          <StaffSessionProvider>
            <StatusBar style="dark" />
            <Gate />
          </StaffSessionProvider>
        </DeviceAuthProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

/**
 * Two gates, stacked (BRIEF §5.3): first the device's own long-lived session, then
 * whichever staff member has PIN-unlocked. Neither needs the network once the
 * device session exists — PIN verification is entirely local. Sync only starts
 * once the device is authenticated (it needs that session to talk to Supabase at
 * all) — it does not wait on staff PIN unlock, since catalogue/stock/staff-list
 * pulls are useful before anyone's even picked up the tablet for the day.
 */
function Gate() {
  const { session, loading: deviceLoading } = useDeviceAuth();

  if (deviceLoading) return null;
  if (!session) return <DeviceSetupScreen />;

  return (
    <SyncProvider>
      <AuthedGate />
    </SyncProvider>
  );
}

/**
 * Guards against an orphaned device session: `provision-account` upserts the
 * `devices` row keyed by (store_id, device_code), so re-provisioning a tablet
 * points its `devices` row at a *new* auth user without ever invalidating the
 * old one's session — a tablet holding that old, still-valid session would
 * otherwise sit forever behind "device or staff not ready" with no way back
 * to DeviceSetupScreen. Once a sync cycle has completed cleanly and this
 * session still resolves to no `devices` row, treat it as stale and sign out
 * so setup can run again.
 */
function AuthedGate() {
  const { signOut } = useDeviceAuth();
  const { active, recordActivity } = useStaffSession();
  const device = useThisDevice();
  const { lastSyncedAt, lastError } = useSyncStatus();
  const orphaned = lastSyncedAt !== null && lastError === null && !device;

  useEffect(() => {
    if (orphaned) void signOut();
  }, [orphaned, signOut]);

  if (orphaned) return null;

  return !active ? (
    <PinUnlockScreen />
  ) : (
    <View className="flex-1" onTouchStart={recordActivity}>
      <Stack screenOptions={{ headerShown: false }} />
    </View>
  );
}
