/** The longest edge a stored logo may have. */
const MAX_EDGE = 600;
/** Refuse anything that would bloat a row every tablet pulls. */
const MAX_STORED_BYTES = 150_000;

export interface LogoResult {
  readonly dataUri: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

/**
 * Turns a picked image file into a data URI small enough to live on a branch row.
 *
 * A data URI rather than a hosted file because receipts print offline — a linked
 * image would be a broken box on a customer's copy at the counter.
 *
 * Downscaled here rather than trusted: the EBC logo as supplied is 9 672 pixels
 * wide, which is several megabytes, and this row is pulled by every tablet
 * whenever it changes. 600 on the longest edge is sharp at the 56px a document
 * header gives it and at print resolution, and lands around 85KB.
 *
 * PNG is kept for PNG and everything else becomes PNG too, because a logo needs
 * a transparent background and JPEG cannot carry one.
 */
export async function fileToLogoDataUri(file: File): Promise<LogoResult> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("Could not read that image");
    // Nothing is painted underneath, so transparency survives.
    context.drawImage(bitmap, 0, 0, width, height);

    const dataUri = canvas.toDataURL("image/png");
    // A data URI is base64: four characters carry three bytes.
    const bytes = Math.round((dataUri.length - dataUri.indexOf(",") - 1) * 0.75);
    if (bytes > MAX_STORED_BYTES) {
      throw new Error(
        `That image is still ${Math.round(bytes / 1024)}KB after resizing. Use a simpler logo — this is stored on the branch and sent to every tablet.`,
      );
    }
    return { dataUri, width, height, bytes };
  } finally {
    bitmap.close();
  }
}
