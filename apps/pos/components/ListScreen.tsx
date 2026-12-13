import { type ReactNode, useRef, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Modal as RNModal, Pressable, ScrollView, Text, View } from "react-native";
import { TextInput } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colour, space, tapTarget } from "@sammys/ui/tokens";

export interface ChipOption<T extends string> {
  readonly key: T;
  readonly label: string;
}

/**
 * The shared shell behind Returns, Parked, Reservations and Orders.
 *
 * Each of those started life as a small dialog that showed nothing until you
 * typed, which only ever served "a customer is standing here right now". The
 * shop also needs to see what's outstanding, chase it and work a queue — so
 * they're all full-screen working lists now, and they should look and behave
 * identically. Extracted rather than copied four times: the search box, the
 * chip rows and the empty states are exactly the parts that drift when
 * duplicated.
 */
export function ListScreen({
  title,
  subtitle,
  searchPlaceholder,
  query,
  onQueryChange,
  chipRows,
  onClose,
  children,
}: {
  readonly title: string;
  readonly subtitle: string;
  readonly searchPlaceholder: string;
  readonly query: string;
  readonly onQueryChange: (value: string) => void;
  /** Rendered above the search box — tabs, filters, sorts. */
  readonly chipRows?: ReactNode;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  // A modal renders in its own view hierarchy on top of everything, so it does
  // not inherit the sell screen's inset — without this its header sits under
  // the status bar. Padding rather than a SafeAreaView so the white header
  // block extends up *behind* the status bar instead of leaving a grey gap.
  const insets = useSafeAreaInsets();

  return (
    <RNModal animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-neutral-50">
        <View className="border-b border-neutral-200 bg-white px-md py-sm" style={{ paddingTop: insets.top + space.sm }}>
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-sm">
              <Text className="text-lg font-semibold text-neutral-900">{title}</Text>
              <Text className="text-xs text-neutral-500">{subtitle}</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close"
              style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={20} color={colour.neutral[500]} />
            </Pressable>
          </View>

          {chipRows}

          <View
            className="mt-sm flex-row items-center rounded-md border border-neutral-200 bg-neutral-50 px-sm"
            style={{ minHeight: tapTarget.web }}
          >
            <Ionicons name="search" size={18} color={colour.neutral[400]} />
            <TextInput
              value={query}
              onChangeText={onQueryChange}
              placeholder={searchPlaceholder}
              placeholderTextColor={colour.neutral[400]}
              className="ml-sm flex-1 text-base text-neutral-900"
              style={{ minHeight: tapTarget.web }}
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => onQueryChange("")}
                style={{ minWidth: 32, minHeight: 32, alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="close-circle" size={18} color={colour.neutral[400]} />
              </Pressable>
            )}
          </View>
        </View>

        <ScrollView className="flex-1" contentContainerStyle={{ padding: space.md, paddingBottom: space.md + insets.bottom }}>
          {children}
        </ScrollView>
      </View>
    </RNModal>
  );
}

/**
 * Two or three mutually exclusive options, shown inline.
 *
 * For the primary tab only (Outstanding/History, Open/History). Everything else
 * goes in a FilterMenu — see the note there for why.
 */
export function SegmentedRow<T extends string>({
  options,
  active,
  onSelect,
}: {
  readonly options: readonly ChipOption<T>[];
  readonly active: T;
  readonly onSelect: (key: T) => void;
}) {
  return (
    <View className="flex-row rounded-md bg-neutral-100 p-xs">
      {options.map((option) => (
        <Pressable
          key={option.key}
          onPress={() => onSelect(option.key)}
          className={`items-center justify-center rounded px-md ${active === option.key ? "bg-white" : ""}`}
          style={{ minHeight: tapTarget.web - space.sm }}
        >
          <Text
            className={`text-xs font-semibold ${active === option.key ? "text-navy-700" : "text-neutral-500"}`}
            numberOfLines={1}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/**
 * A filter or sort, collapsed to one button that names the current choice.
 *
 * These were rows of pill chips — every option visible at once. Returns spent
 * three such rows (tab, filter, sort) and about 200px before the search box,
 * which read as clutter and pushed the actual list off the screen. Showing ten
 * options permanently to communicate the one that is active is a poor trade on
 * a screen whose job is the list.
 *
 * The trigger keeps a full 44px target: the chips were too *tall and numerous*,
 * not too easy to hit, and shrinking below the minimum tap target to save
 * pixels would fix the look by making the thing harder to use. The saving comes
 * from three rows becoming one.
 *
 * The menu measures its trigger and opens beneath it, so it reads as belonging
 * to that button rather than arriving from nowhere.
 */
export function FilterMenu<T extends string>({
  options,
  active,
  onSelect,
  prefix,
  hidden,
}: {
  readonly options: readonly ChipOption<T>[];
  readonly active: T;
  readonly onSelect: (key: T) => void;
  /** Shown before the active label, e.g. "↕ " for a sort. */
  readonly prefix?: string;
  readonly hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, width: 0 });
  const trigger = useRef<View>(null);
  const activeLabel = options.find((option) => option.key === active)?.label ?? "";

  if (hidden === true) return null;

  return (
    <>
      <Pressable
        ref={trigger}
        onPress={() => {
          // Measured on press rather than on layout: inside a Modal the
          // on-layout position is relative to the modal, and the menu is
          // rendered in a second one.
          trigger.current?.measureInWindow((x, y, width, height) => {
            setAnchor({ x, y: y + height + space.xs, width });
            setOpen(true);
          });
        }}
        className="flex-row items-center rounded-md border border-neutral-200 bg-white px-sm"
        style={{ minHeight: tapTarget.web }}
      >
        <Text className="text-xs font-medium text-neutral-700" numberOfLines={1}>
          {prefix ?? ""}
          {activeLabel}
        </Text>
        <Ionicons name="chevron-down" size={14} color={colour.neutral[400]} style={{ marginLeft: space.xs }} />
      </Pressable>

      <RNModal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable className="flex-1" onPress={() => setOpen(false)}>
          <View
            className="absolute rounded-md border border-neutral-200 bg-white py-xs"
            style={{ top: anchor.y, left: anchor.x, minWidth: Math.max(anchor.width, 180), elevation: 8 }}
          >
            {options.map((option) => (
              <Pressable
                key={option.key}
                onPress={() => {
                  onSelect(option.key);
                  setOpen(false);
                }}
                className={`flex-row items-center justify-between px-md ${option.key === active ? "bg-navy-50" : ""}`}
                style={{ minHeight: tapTarget.web }}
              >
                <Text
                  className={`text-sm ${option.key === active ? "font-semibold text-navy-700" : "text-neutral-700"}`}
                >
                  {option.label}
                </Text>
                {option.key === active && (
                  <Ionicons name="checkmark" size={16} color={colour.navy[500]} style={{ marginLeft: space.md }} />
                )}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </RNModal>
    </>
  );
}

export function EmptyState({ title, body }: { readonly title: string; readonly body: string }) {
  return (
    <View className="items-center p-xl">
      <Text className="text-base font-medium text-neutral-900">{title}</Text>
      <Text className="mt-xs text-center text-sm text-neutral-500">{body}</Text>
    </View>
  );
}

/**
 * The full-screen shell for a single record — an order, and anything else that
 * is a working screen rather than a question.
 *
 * `ListScreen` already made Returns, Parked, Reservations and Orders full-screen
 * lists. Tapping a row then dropped back into an 80%-tall centred dialog, so the
 * Orders tab was a screen that opened pop-ups: a 400-line new-order form and a
 * detail view with line items, both in a box smaller than the screen they were
 * launched from. This is the same header/scroll/footer frame as ListScreen so
 * the two read as one place.
 *
 * `footer` is pinned outside the scroll area: the primary action on a long form
 * must not require scrolling to the bottom to find.
 */
export function FormScreen({
  title,
  subtitle,
  onClose,
  footer,
  children,
}: {
  readonly title: string;
  readonly subtitle?: string;
  readonly onClose: () => void;
  readonly footer?: ReactNode;
  readonly children: ReactNode;
}) {
  const insets = useSafeAreaInsets();

  return (
    <RNModal animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-neutral-50">
        <View className="border-b border-neutral-200 bg-white px-md py-sm" style={{ paddingTop: insets.top + space.sm }}>
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-sm">
              <Text className="text-lg font-semibold text-neutral-900">{title}</Text>
              {subtitle !== undefined && <Text className="text-xs text-neutral-500">{subtitle}</Text>}
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close"
              style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}
            >
              <Ionicons name="close" size={20} color={colour.neutral[500]} />
            </Pressable>
          </View>
        </View>

        {/* keyboardShouldPersistTaps: with the keyboard up, the first tap on a
            button would otherwise be spent dismissing it, so every action on
            these forms took two taps. */}
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: space.md, paddingBottom: footer === undefined ? space.md + insets.bottom : space.md }}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
        >
          {children}
        </ScrollView>

        {footer !== undefined && (
          <View
            className="border-t border-neutral-200 bg-white px-md py-sm"
            style={{ paddingBottom: space.sm + insets.bottom }}
          >
            {footer}
          </View>
        )}
      </View>
    </RNModal>
  );
}
