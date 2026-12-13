/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement } from "react";

/** A realistic Android tablet: 24dp status bar, 24dp gesture bar. */
export const useSafeAreaInsets = () => ({ top: 24, bottom: 24, left: 0, right: 0 });
export const SafeAreaProvider = (props: any) => createElement("SafeAreaProvider", null, props.children);
export const SafeAreaView = (props: any) => createElement("SafeAreaView", props, props.children);
