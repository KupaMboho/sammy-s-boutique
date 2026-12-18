import { initialTile } from "@sammys/ui";
import { useState } from "react";

/**
 * A product's picture, or its coloured initial tile (ADR-021). Decorative: the
 * name is always written beside it.
 */
export function ProductThumb({
  name,
  url,
  size = 40,
}: {
  readonly name: string;
  readonly url: string | undefined;
  readonly size?: number;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const box = { width: size, height: size };
  if (url && failed !== url) {
    return (
      <img
        src={url}
        alt=""
        style={box}
        className="shrink-0 rounded-md object-cover"
        onError={() => setFailed(url)}
      />
    );
  }
  const tile = initialTile(name);
  return (
    <span
      aria-hidden="true"
      style={{ ...box, backgroundColor: tile.bg, color: tile.fg, fontSize: size / 2.2 }}
      className="inline-flex shrink-0 items-center justify-center rounded-md font-bold"
    >
      {tile.letter}
    </span>
  );
}
