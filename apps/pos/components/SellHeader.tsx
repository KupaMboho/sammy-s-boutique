import { Ionicons } from "@expo/vector-icons";
import { Pressable, Text, TextInput, View } from "react-native";
import { colour, tapTarget } from "@sammys/ui/tokens";
import { SyncStatusIndicator } from "./SyncStatusIndicator";

/**
 * The sell screen's top bar: who this shop is and what day it is on the left,
 * search and session state on the right. Previously the store name was a line
 * of text buried in the corner of the navy sidebar and search was a bare
 * bordered input in its own white strip — neither read as a header, so the
 * screen opened with no anchor.
 */
export function SellHeader({
  storeName,
  staffName,
  staffRole,
  search,
  onSearchChange,
  isTablet,
}: {
  readonly storeName: string;
  readonly staffName: string | undefined;
  readonly staffRole: string | undefined;
  readonly search: string;
  readonly onSearchChange: (value: string) => void;
  readonly isTablet: boolean;
}) {
  const today = new Date().toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <View className="border-b border-neutral-200 bg-white px-md py-sm">
      <View className={isTablet ? "flex-row items-center justify-between" : "gap-sm"}>
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-lg font-semibold text-neutral-900">{storeName}</Text>
            <Text className="text-xs text-neutral-500">{today}</Text>
          </View>
          {!isTablet && <SyncStatusIndicator />}
        </View>

        <View className={isTablet ? "flex-row items-center gap-md" : ""}>
          <View
            className="flex-row items-center rounded-md border border-neutral-200 bg-neutral-50 px-sm"
            style={{ minHeight: tapTarget.web, minWidth: isTablet ? 280 : undefined }}
          >
            <Ionicons name="search" size={18} color={colour.neutral[400]} />
            <TextInput
              value={search}
              onChangeText={onSearchChange}
              placeholder="Search products..."
              placeholderTextColor={colour.neutral[400]}
              className="ml-sm flex-1 text-base text-neutral-900"
              style={{ minHeight: tapTarget.web }}
            />
            {search.length > 0 && (
              <Pressable
                onPress={() => onSearchChange("")}
                style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="close-circle" size={18} color={colour.neutral[400]} />
              </Pressable>
            )}
          </View>

          {isTablet && (
            <View className="items-end">
              <SyncStatusIndicator />
              {staffName && (
                <Text className="mt-xs text-xs text-neutral-500">
                  {staffName}
                  {staffRole ? ` · ${staffRole}` : ""}
                </Text>
              )}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
