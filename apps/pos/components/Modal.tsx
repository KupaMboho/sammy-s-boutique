import type { ReactNode } from "react";
import { Modal as RNModal, Pressable, ScrollView, Text, View } from "react-native";
import { space, tapTarget } from "@sammys/ui/tokens";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function Modal({
  title,
  onClose,
  children,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  // The card is centred, so it only reaches the status bar when it is tall —
  // max-h-85% on a short screen. Insetting the frame keeps the title row clear
  // of the notification bar in that case; the backdrop still covers the screen.
  const insets = useSafeAreaInsets();

  return (
    <RNModal transparent animationType="fade" onRequestClose={onClose}>
      <View
        className="flex-1 items-center justify-center p-lg"
        style={{ paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.lg }}
      >
        {/* The dismiss target sits *behind* the card as an absolutely
            positioned sibling, not as its parent.
            
            It used to wrap the card, with the card a no-op Pressable to swallow
            taps. That works for taps and breaks drags: on Android the wrapping
            Pressable claims the touch responder on touch-start, so a finger
            dragging inside the card was competing with the ScrollView for the
            same gesture, and long content simply refused to scroll. Two
            siblings cannot fight over a responder. */}
        <Pressable
          onPress={onClose}
          accessibilityLabel="Close"
          style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: "rgba(0,0,0,0.4)" }}
        />

        <View className="max-h-[85%] w-full max-w-xl rounded-lg bg-white p-lg">
          <View className="mb-md flex-row items-center justify-between border-b border-neutral-100 pb-sm">
            <Text className="text-lg font-semibold text-neutral-900">{title}</Text>
            <Pressable onPress={onClose} className="p-xs" style={{ minWidth: tapTarget.web, minHeight: tapTarget.web, alignItems: "center", justifyContent: "center" }}>
              <Text className="text-neutral-500">✕</Text>
            </Pressable>
          </View>
          {/* flexShrink lets the ScrollView be *shorter* than its content, which
              is what gives it a scrollable viewport at all. Without it the card
              clamped at max-height while the ScrollView still measured itself
              at full content height, so the overflow was clipped and there was
              nothing to scroll — the reported jam.

              keyboardShouldPersistTaps: these dialogs are mostly forms. With
              the keyboard up, the first tap on a button was being spent
              dismissing the keyboard, so every action needed two taps. */}
          <ScrollView
            style={{ flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </RNModal>
  );
}
