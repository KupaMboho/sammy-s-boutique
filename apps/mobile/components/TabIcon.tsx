import type { ColorValue } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

type Name = "sell" | "sales" | "stock" | "dashboard" | "more";

/** Simple line icons drawn with react-native-svg, so no icon-font dependency. */
export function TabIcon({
  name,
  color,
  size = 26,
}: {
  readonly name: Name;
  readonly color: ColorValue;
  readonly size?: number;
}) {
  const stroke = {
    stroke: color,
    strokeWidth: 2,
    fill: "none",
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === "sell" ? (
        <>
          <Path d="M6 7h12l-1 13H7L6 7z" {...stroke} />
          <Path d="M9 7a3 3 0 0 1 6 0" {...stroke} />
        </>
      ) : null}
      {name === "sales" ? (
        <>
          <Path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" {...stroke} />
          <Path d="M9 8h6M9 12h6M9 16h3" {...stroke} />
        </>
      ) : null}
      {name === "stock" ? (
        <>
          <Path d="M3 7l9-4 9 4-9 4-9-4z" {...stroke} />
          <Path d="M3 7v10l9 4 9-4V7" {...stroke} />
          <Path d="M12 11v10" {...stroke} />
        </>
      ) : null}
      {name === "dashboard" ? (
        <>
          <Rect x="4" y="12" width="4" height="8" rx="1" {...stroke} />
          <Rect x="10" y="7" width="4" height="13" rx="1" {...stroke} />
          <Rect x="16" y="4" width="4" height="16" rx="1" {...stroke} />
        </>
      ) : null}
      {name === "more" ? (
        <>
          <Circle cx="5" cy="12" r="1.6" fill={color} />
          <Circle cx="12" cy="12" r="1.6" fill={color} />
          <Circle cx="19" cy="12" r="1.6" fill={color} />
        </>
      ) : null}
    </Svg>
  );
}
