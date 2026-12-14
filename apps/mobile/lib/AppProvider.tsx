import type { SQLiteDatabase } from "expo-sqlite";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from "react";
import { ActivityIndicator, Dimensions, StyleSheet, View } from "react-native";
import { breakpoint, semantic, space } from "@sammys/ui";
import { Button } from "../components/ui/Button";
import { Text } from "../components/ui/Text";
import { getDb } from "./db";
import { newId } from "./db/ids";
import { type Db, expoDb } from "./db/port";
import type { WriteContext } from "./db/writeLocal";
import { type DeviceRow, ensureDevice } from "./device";
import { importSeedIfNeeded } from "./seed/importSeed";
import { OWNER_STAFF_ID, ensureOwnerStaff } from "./staff/staff";

interface AppState {
  readonly db: SQLiteDatabase;
  /** The same database behind the repositories' interface. */
  readonly repo: Db;
  readonly device: DeviceRow;
  /** One clock reading and this device's id, for a single user action's writes. */
  readonly writeContext: () => WriteContext;
}

const AppContext = createContext<AppState | null>(null);

/**
 * Opens and migrates SQLite, makes sure this install has a device id, and imports
 * the seed catalogue on first run. Nothing else renders until that has worked:
 * every screen can assume the database is ready.
 */
export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const start = useCallback(async () => {
    setError(null);
    try {
      const db = await getDb();
      const isTablet =
        Math.min(Dimensions.get("window").width, Dimensions.get("window").height) >=
        breakpoint.tablet;
      const device = await ensureDevice(db, isTablet);
      await importSeedIfNeeded(db, device.id);
      const repo = expoDb(db);
      await ensureOwnerStaff(repo, {
        deviceId: device.id,
        now: new Date().toISOString(),
        newId,
        staffId: OWNER_STAFF_ID,
      });
      setState({
        db,
        repo,
        device,
        writeContext: () => ({ deviceId: device.id, now: new Date().toISOString(), newId }),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    start();
  }, [start]);

  if (error) {
    return (
      <View style={styles.centre}>
        <Text variant="heading">The app couldn't start</Text>
        <Text tone="secondary" style={styles.text}>
          {error}
        </Text>
        <Button label="Try again" onPress={start} />
      </View>
    );
  }

  if (!state) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator color={semantic.primary} size="large" />
      </View>
    );
  }

  return <AppContext.Provider value={state}>{children}</AppContext.Provider>;
}

export function useApp(): AppState {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

const styles = StyleSheet.create({
  centre: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: space.md,
    padding: space.lg,
    backgroundColor: semantic.background,
  },
  text: { textAlign: "center" },
});
