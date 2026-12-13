import { type DayPoint, formatDay, formatUsd } from "@sammys/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Line, Rect } from "react-native-svg";
import { colour, semantic, space } from "@sammys/ui";
import { Text } from "./ui/Text";

const HEIGHT = 120;
const GAP_RATIO = 0.25;

/**
 * Daily revenue as bars, refunds below the line. Drawn with react-native-svg (no
 * chart library). The best and worst days are also given in text, so the chart is
 * never the only way to read the numbers.
 */
export function TrendChart({ days }: { readonly days: readonly DayPoint[] }) {
  const [width, setWidth] = useState(0);
  const max = Math.max(0, ...days.map((d) => d.revenueCents));
  const min = Math.min(0, ...days.map((d) => d.revenueCents));
  const span = max - min || 1;
  const zeroY = (max / span) * HEIGHT;
  const slot = days.length > 0 ? width / days.length : 0;
  const barWidth = Math.max(1, slot * (1 - GAP_RATIO));

  const best = days.reduce<DayPoint | null>(
    (b, d) => (d.revenueCents > (b?.revenueCents ?? 0) ? d : b),
    null,
  );
  const summary = best
    ? `Best day ${formatDay(best.date)}: ${formatUsd(best.revenueCents)}`
    : "No sales on these days";

  return (
    <View
      style={styles.wrap}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Daily sales chart. ${summary}`}
    >
      <View style={styles.chart} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          <Svg width={width} height={HEIGHT}>
            {days.map((d, i) => {
              if (d.revenueCents === 0) return null;
              const h = (Math.abs(d.revenueCents) / span) * HEIGHT;
              const y = d.revenueCents > 0 ? zeroY - h : zeroY;
              return (
                <Rect
                  key={d.date}
                  x={i * slot + (slot - barWidth) / 2}
                  y={y}
                  width={barWidth}
                  height={Math.max(1, h)}
                  rx={barWidth > 6 ? 2 : 0}
                  fill={d.revenueCents > 0 ? semantic.primary : colour.danger.solid}
                />
              );
            })}
            <Line
              x1={0}
              x2={width}
              y1={zeroY}
              y2={zeroY}
              stroke={semantic.borderStrong}
              strokeWidth={1}
            />
          </Svg>
        ) : null}
      </View>
      {days.length > 0 ? (
        <View style={styles.axis}>
          <Text variant="caption" tone="secondary">
            {formatDay(days[0]!.date)}
          </Text>
          <Text variant="caption" tone="secondary">
            {formatDay(days[days.length - 1]!.date)}
          </Text>
        </View>
      ) : null}
      <Text tone="secondary">{summary}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs },
  chart: { height: HEIGHT },
  axis: { flexDirection: "row", justifyContent: "space-between" },
});
