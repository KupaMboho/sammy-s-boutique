/* eslint-disable @typescript-eslint/no-explicit-any */
import { createElement, type ReactElement } from "react";
import TestRenderer, { act } from "react-test-renderer";

export interface Rendered {
  readonly root: TestRenderer.ReactTestRenderer;
  /** Every string rendered anywhere in the tree, in order. */
  texts(): string[];
  /** True when some Text in the tree contains this substring. */
  hasText(needle: string): boolean;
  /** The first pressable whose descendant text contains this substring. */
  press(label: string): void;
  /** Count of rendered elements of a host type, e.g. "ScrollView". */
  count(hostType: string): number;
  /** Lets pending promises settle — screens load their rows in an effect. */
  flush(): Promise<void>;
  unmount(): void;
}

/** Renders a component with react-test-renderer and returns small queries over it. */
export function render(element: ReactElement): Rendered {
  let root!: TestRenderer.ReactTestRenderer;
  act(() => {
    root = TestRenderer.create(element);
  });

  const texts = (): string[] => {
    const out: string[] = [];
    const walk = (node: any): void => {
      if (node === null || node === undefined || typeof node === "boolean") return;
      // toJSON returns an array when the root renders a fragment with several
      // children — which is exactly the case for a component whose menu is a
      // sibling of its trigger.
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node === "string" || typeof node === "number") {
        out.push(String(node));
        return;
      }
      const children = node.children ?? node.props?.children;
      if (Array.isArray(children)) children.forEach(walk);
      else if (children !== undefined) walk(children);
    };
    walk(root.toJSON());
    return out;
  };

  const hasText = (needle: string): boolean => texts().some((t) => t.includes(needle));

  const press = (label: string): void => {
    const pressables = root.root.findAll(
      (node) => typeof node.type === "string" && String(node.type) === "Pressable" && typeof node.props.onPress === "function",
    );
    const textsUnder = (node: any): string[] => {
      const found: string[] = [];
      const walk = (child: any): void => {
        if (typeof child === "string") found.push(child);
        else if (Array.isArray(child)) child.forEach(walk);
        else if (child?.props?.children !== undefined) walk(child.props.children);
      };
      walk(node.props.children);
      return found;
    };

    // The most specific match, not the first. A dropdown's dismiss backdrop
    // wraps the whole menu, so it "contains" every option label and would
    // otherwise swallow every press aimed at an option inside it.
    const target = pressables
      .map((node) => ({ node, own: textsUnder(node) }))
      .filter((candidate) => candidate.own.some((t) => t.includes(label)))
      .sort((a, b) => a.own.length - b.own.length)[0]?.node;
    if (!target) throw new Error(`No pressable containing "${label}". Text present: ${texts().join(" | ")}`);
    act(() => {
      target.props.onPress();
    });
  };

  const count = (hostType: string): number =>
    root.root.findAll((node) => typeof node.type === "string" && node.type === hostType).length;

  /** Lets pending promises settle — screens load their rows in an effect. */
  const flush = async (): Promise<void> => {
    await act(async () => {
      await Promise.resolve();
    });
  };

  return { root, texts, hasText, press, count, flush, unmount: () => act(() => root.unmount()) };
}

export { createElement, act };
