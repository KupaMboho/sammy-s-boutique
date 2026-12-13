/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Stand-ins for the React Native primitives, so the POS screens can render in Node.
 *
 * React Native's own source is Flow-typed and expects the Metro bundler, which
 * Vitest is not; the alternative (jest-expo) means a second test runner in a
 * repo that already standardised on Vitest.
 *
 * What this proves and does not prove: it exercises *our* composition — hook
 * order, which branch renders, whether props reach the right child, whether a
 * press is wired to the right callback. It proves nothing about React Native's
 * layout, gesture or scroll behaviour. Those need a device.
 */
import { createElement, forwardRef } from "react";

/** A leaf host element react-test-renderer can render without a native module. */
function make(name: string) {
  const Component = forwardRef<any, any>((props, ref) => {
    // FilterMenu measures its trigger to place the dropdown beneath it.
    if (ref && typeof ref === "object") {
      (ref as any).current = { measureInWindow: (cb: any) => cb(0, 0, 100, 44) };
    }
    return createElement(name, props, props.children);
  });
  Component.displayName = name;
  return Component;
}

export const View = make("View");
export const Text = make("Text");
export const Pressable = make("Pressable");
export const ScrollView = make("ScrollView");
export const TextInput = make("TextInput");
export const Image = make("Image");
export const ActivityIndicator = make("ActivityIndicator");
export const Switch = make("Switch");

/** Mirrors RN's behaviour: `visible={false}` renders nothing. */
export const Modal = forwardRef<any, any>((props, _ref) => {
  if (props.visible === false) return null;
  return createElement("Modal", props, props.children);
});
Modal.displayName = "Modal";

export const FlatList = forwardRef<any, any>((props, _ref) => {
  const { data, renderItem, ListEmptyComponent, keyExtractor, ...rest } = props;
  const rows: any[] = data ?? [];
  const children =
    rows.length === 0
      ? (ListEmptyComponent ?? null)
      : rows.map((item, index) =>
          createElement(
            "Row",
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem({ item, index }),
          ),
        );
  return createElement("FlatList", rest, children);
});
FlatList.displayName = "FlatList";

export const Platform = { OS: "android", select: (o: any) => o.android ?? o.default };
export const useWindowDimensions = () => ({ width: 1280, height: 800, scale: 2, fontScale: 1 });
export const Dimensions = { get: () => ({ width: 1280, height: 800, scale: 2, fontScale: 1 }) };
export const Alert = { alert: () => undefined };
export const Keyboard = { dismiss: () => undefined };
export const StyleSheet = {
  create: (styles: any) => styles,
  flatten: (style: any) => (Array.isArray(style) ? Object.assign({}, ...style.filter(Boolean)) : (style ?? {})),
  absoluteFillObject: {},
};
export const AppState = { currentState: "active", addEventListener: () => ({ remove: () => undefined }) };
