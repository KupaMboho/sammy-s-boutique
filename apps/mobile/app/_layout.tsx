import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { semantic } from "@sammys/ui";
import { SetPinScreen, UnlockScreen } from "../components/LockScreen";
import { AppProvider } from "../lib/AppProvider";
import { CartProvider } from "../lib/cart/CartProvider";
import { LockProvider, useLock } from "../lib/lock/LockProvider";
import { SyncProvider } from "../lib/sync/SyncProvider";

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <LockProvider>
        <AppProvider>
          <SyncProvider>
            <CartProvider>
              <LockedApp />
            </CartProvider>
          </SyncProvider>
        </AppProvider>
      </LockProvider>
    </SafeAreaProvider>
  );
}

/**
 * The lock is an overlay, not a route: the app underneath keeps its place (a
 * half-built cart survives a lock), and nothing behind it is reachable by touch
 * or by the screen reader while it shows.
 */
function LockedApp() {
  const { status } = useLock();
  const locked = status !== "unlocked";
  return (
    <View style={styles.fill}>
      <View style={styles.fill} importantForAccessibility={locked ? "no-hide-descendants" : "auto"}>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: semantic.background },
            headerTintColor: semantic.primary,
            headerTitleStyle: { color: semantic.textPrimary },
            headerStyle: { backgroundColor: semantic.background },
          }}
        />
      </View>
      {status === "loading" ? <View style={[StyleSheet.absoluteFill, styles.cover]} /> : null}
      {status === "setup" ? (
        <View style={StyleSheet.absoluteFill}>
          <SetPinScreen />
        </View>
      ) : null}
      {status === "locked" ? (
        <View style={StyleSheet.absoluteFill}>
          <UnlockScreen />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: { backgroundColor: semantic.background },
});
