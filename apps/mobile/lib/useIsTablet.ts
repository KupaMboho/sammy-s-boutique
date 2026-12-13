import { useWindowDimensions } from "react-native";
import { breakpoint } from "@sammys/ui";

/** Phone = single column; tablet = split view (catalogue | cart). */
export function useIsTablet(): boolean {
  return useWindowDimensions().width >= breakpoint.tablet;
}
