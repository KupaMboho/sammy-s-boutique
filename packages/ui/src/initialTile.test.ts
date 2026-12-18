import { describe, expect, it } from "vitest";
import { AA_NORMAL, contrastRatio } from "./contrast";
import { INITIAL_TILES, initialTile } from "./initialTile";

describe("initialTile", () => {
  it("uses the first letter or digit, upper-cased", () => {
    expect(initialTile("bg acrylic brush").letter).toBe("B");
    expect(initialTile("  (3D) nail art").letter).toBe("3");
    expect(initialTile("").letter).toBe("?");
  });

  it("gives the same name the same colour, ignoring case", () => {
    expect(initialTile("Rotary drill")).toEqual(initialTile("rotary DRILL"));
  });

  it.each(INITIAL_TILES.map((t, i) => [i, t.fg, t.bg] as const))(
    "tile %i passes 4.5:1",
    (_i, fg, bg) => {
      expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(AA_NORMAL);
    },
  );
});
