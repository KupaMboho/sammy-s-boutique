import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { colour } from "@sammys/ui";

/**
 * Placeholder "SB" monogram until Sammy has a real logo. Same artwork as
 * assets/sb-monogram.svg (app icon source).
 */
export function Logo({ size = 96 }: { readonly size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Sammy's Boutique">
      <Circle cx="50" cy="50" r="48" fill={colour.fuchsia[500]} />
      <Circle cx="50" cy="50" r="42" fill="none" stroke={colour.fuchsia[100]} strokeWidth="1.5" />
      <SvgText
        x="50"
        y="62"
        textAnchor="middle"
        fontSize="36"
        fontWeight="700"
        fontFamily="serif"
        letterSpacing="1"
        fill={colour.neutral[0]}
      >
        SB
      </SvgText>
    </Svg>
  );
}
