import { Stack } from "expo-router";
import { CartPanel } from "../components/CartPanel";
import { Screen } from "../components/ui/Screen";

/** Phone only: the tablet shows the cart beside the products. */
export default function CartScreen() {
  return (
    <Screen scroll={false}>
      <Stack.Screen options={{ headerShown: true, title: "Cart" }} />
      <CartPanel />
    </Screen>
  );
}
