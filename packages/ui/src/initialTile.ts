import { colour, semantic } from "./tokens";

/**
 * The placeholder shown for a product with no picture (ADR-021): its first letter
 * on a soft colour. The colour comes from the name, so a product keeps the same
 * tile on the phone and the website. Every pairing is in tokens.test.ts.
 */
export const INITIAL_TILES = [
  { bg: semantic.primarySoft, fg: semantic.onPrimarySoft },
  { bg: colour.info.bg, fg: colour.info.fg },
  { bg: colour.success.bg, fg: colour.success.fg },
  { bg: colour.warning.bg, fg: colour.warning.fg },
  { bg: colour.offline.bg, fg: colour.offline.fg },
] as const;

export interface InitialTile {
  readonly letter: string;
  readonly bg: string;
  readonly fg: string;
}

export function initialTile(name: string): InitialTile {
  const trimmed = name.trim();
  const first = Array.from(trimmed).find((ch) => /[\p{L}\p{N}]/u.test(ch));
  let hash = 0;
  for (const ch of trimmed.toLowerCase()) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  const tile = INITIAL_TILES[hash % INITIAL_TILES.length] ?? INITIAL_TILES[0];
  return { letter: (first ?? "?").toUpperCase(), bg: tile.bg, fg: tile.fg };
}
