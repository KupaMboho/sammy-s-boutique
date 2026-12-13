import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, Text, View } from "react-native";
import { space, tapTarget } from "@sammys/ui/tokens";

export interface RailAction {
  readonly key: string;
  readonly label: string;
  readonly icon: keyof typeof Ionicons.glyphMap;
  readonly onPress: () => void;
  /** Rendered apart from the rest, at the far end — shift/session actions. */
  readonly footer?: boolean;
}

/**
 * The sell screen's navigation. Replaces eight wrapped `text-xs` buttons that
 * were crammed beside the cashier's name, where "No sale" and "Close shift"
 * carried the same weight as "Returns" and nothing was reliably tappable.
 *
 * Icon + label, one per row, at the standard POS tap target (56dp) — a cashier
 * mid-queue is aiming at these without looking. Vertical rail on a tablet;
 * on a phone the same actions become a horizontally scrolling strip, since a
 * fixed side rail would eat width the product grid needs (ADR-006).
 */
export function IconRail({
  actions,
  isTablet,
}: {
  readonly actions: readonly RailAction[];
  readonly isTablet: boolean;
}) {
  const main = actions.filter((action) => !action.footer);
  const footer = actions.filter((action) => action.footer);

  if (!isTablet) {
    return (
      <View className="border-b border-navy-800 bg-navy-900">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.sm }}>
          {actions.map((action) => (
            <Pressable
              key={action.key}
              onPress={action.onPress}
              className="mx-xs items-center justify-center rounded-md px-sm active:bg-navy-800"
              style={{ minHeight: tapTarget.pos, minWidth: tapTarget.posPrimary }}
            >
              <Ionicons name={action.icon} size={20} color="#FFFFFF" />
              <Text className="mt-xs text-xs font-medium text-navy-100">{action.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <View className="w-28 border-r border-navy-800 bg-navy-900 py-sm">
      <ScrollView showsVerticalScrollIndicator={false}>
        {main.map((action) => (
          <RailButton key={action.key} action={action} />
        ))}
      </ScrollView>
      {footer.length > 0 && (
        <View className="mt-sm border-t border-navy-800 pt-sm">
          {footer.map((action) => (
            <RailButton key={action.key} action={action} />
          ))}
        </View>
      )}
    </View>
  );
}

function RailButton({ action }: { readonly action: RailAction }) {
  return (
    <Pressable
      onPress={action.onPress}
      className="mx-xs mb-xs items-center justify-center rounded-md px-xs py-sm active:bg-navy-800"
      style={{ minHeight: tapTarget.pos }}
    >
      <Ionicons name={action.icon} size={22} color="#FFFFFF" />
      <Text className="mt-xs text-center text-xs font-medium text-navy-100" numberOfLines={1}>
        {action.label}
      </Text>
    </Pressable>
  );
}
