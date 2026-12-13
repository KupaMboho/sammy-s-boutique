/**
 * Guards for values interpolated into the HTML this package generates
 * (receipts, quotations, invoices). Pure string work, no DOM — these run on the
 * tablet, in the browser and in Vitest alike.
 */

/**
 * The image types a document may embed. PNG carries the transparency a logo
 * needs; the rest are here because a branch may upload what it already has.
 * SVG is deliberately absent: an SVG is a document that can carry script, so
 * embedding one would reintroduce exactly what this module exists to stop.
 */
const ALLOWED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

const DATA_URI = new RegExp(
  `^data:(${ALLOWED_IMAGE_TYPES.join("|")});base64,[A-Za-z0-9+/]+={0,2}$`,
);

/**
 * Returns the value only if it is a base64 image data URI, else null.
 *
 * Two reasons this is a whitelist rather than an escape:
 *
 * 1. **It is interpolated into `src="…"`.** `stores.logo_data_uri` is a plain
 *    text column that any owner or manager can write through PostgREST, and it
 *    syncs to every tablet. A value containing a quote closes the attribute and
 *    whatever follows is markup — on a receipt rendered by expo-print, and on a
 *    quotation a customer opens. Escaping alone would close that hole.
 *
 * 2. **Escaping alone would not close the others.** `javascript:` is not markup
 *    and survives escaping. An `https://` URL survives too, and would quietly
 *    break CLAUDE.md rule 10: a receipt must print with the network off, and a
 *    remote logo turns every print into a request that fails in a queue and
 *    tells whoever hosts it when and where the receipt was printed.
 *
 * A rejected logo yields a document with no logo, never a broken or dangerous
 * one — the sale is already committed by the time this runs and must not fail
 * for a bad image.
 */
export function safeImageDataUri(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value === "") return null;
  return DATA_URI.test(value) ? value : null;
}

/** Escapes text for HTML element content and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
