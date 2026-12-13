import { ScrollView, Pressable, Text, View } from "react-native";
import { space, tapTarget } from "@sammys/ui/tokens";
import type { CategoryRow } from "../lib/catalogue/useCatalogue";

/**
 * Underlined tabs rather than filled pills: with every category carrying a
 * solid navy background the row competed with the product grid and the cart's
 * primary action for attention. An underline marks the active category just as
 * clearly at a glance while sitting quietly behind the products themselves.
 */
export function CategoryTabs({
  categories,
  activeId,
  onSelect,
}: {
  readonly categories: readonly CategoryRow[];
  readonly activeId: string | null;
  readonly onSelect: (id: string | null) => void;
}) {
  const tabs: { id: string | null; name: string }[] = [
    { id: null, name: "All" },
    ...categories.map((category) => ({ id: category.id, name: category.name })),
  ];

  return (
    <View className="border-b border-neutral-200 bg-white">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.sm }}>
        {tabs.map((tab) => {
          const active = activeId === tab.id;
          return (
            <Pressable
              key={tab.id ?? "all"}
              onPress={() => onSelect(tab.id)}
              className="mx-xs items-center justify-end px-sm"
              style={{ minHeight: tapTarget.pos }}
            >
              <Text className={`pb-xs text-sm ${active ? "font-semibold text-navy-700" : "font-medium text-neutral-500"}`}>
                {tab.name}
              </Text>
              <View className={`h-0.5 w-full rounded-full ${active ? "bg-navy-500" : "bg-transparent"}`} />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
