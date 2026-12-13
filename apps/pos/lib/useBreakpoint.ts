import { useWindowDimensions } from "react-native";
import { breakpoint } from "@sammys/ui/tokens";

/**
 * ADR-006: v1 targets any Android 8+ screen, not one fixed tablet. The sell screen
 * needs two real layouts, not a single landscape-locked one — this is the switch.
 */
export function useIsTabletLayout(): boolean {
  const { width } = useWindowDimensions();
  return width >= breakpoint.posTablet;
}
