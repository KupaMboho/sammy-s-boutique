import type { ReactNode } from "react";
import { Text as RNText, type TextProps, type TextStyle } from "react-native";
import { fontSize, fontWeight, semantic } from "@sammys/ui";

type Variant = "display" | "title" | "heading" | "body" | "label" | "caption";

const VARIANTS: Record<Variant, TextStyle> = {
  display: {
    fontSize: fontSize.display,
    fontWeight: fontWeight.bold,
    fontVariant: ["tabular-nums"],
  },
  title: { fontSize: fontSize["2xl"], fontWeight: fontWeight.bold },
  heading: { fontSize: fontSize.lg, fontWeight: fontWeight.semibold },
  body: { fontSize: fontSize.base, fontWeight: fontWeight.regular },
  label: { fontSize: fontSize.sm, fontWeight: fontWeight.medium },
  caption: { fontSize: fontSize.xs, fontWeight: fontWeight.regular },
};

interface Props extends TextProps {
  readonly variant?: Variant;
  readonly tone?: "primary" | "secondary" | "inverse" | "brand";
  readonly children: ReactNode;
}

const TONES = {
  primary: semantic.textPrimary,
  secondary: semantic.textSecondary,
  inverse: semantic.textInverse,
  brand: semantic.primary,
} as const;

export function Text({ variant = "body", tone = "primary", style, children, ...rest }: Props) {
  return (
    <RNText {...rest} style={[VARIANTS[variant], { color: TONES[tone] }, style]}>
      {children}
    </RNText>
  );
}
