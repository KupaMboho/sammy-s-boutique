import { isImageName } from "@sammys/sync";
import type { Db } from "../db/port";
import { type WriteContext, updateRow } from "../db/writeLocal";

/**
 * The database side of product pictures (ADR-021). The file itself is handled by
 * imageFiles.ts; this records which picture a product shows (synced) and which
 * pictures this device still has to upload (local only).
 */

/** Sets or clears a product's picture. A new picture is queued for upload. */
export async function setProductImage(
  db: Db,
  ctx: WriteContext,
  productId: string,
  imageName: string | null,
): Promise<void> {
  if (imageName !== null && !isImageName(imageName)) throw new Error("Not a picture name");
  await db.transaction(async () => {
    await updateRow(db, ctx, "products", productId, { image_id: imageName });
    if (imageName !== null) {
      await db.run(
        `insert into _image_uploads (image_name, created_at) values ($name, $now)
         on conflict (image_name) do nothing`,
        { $name: imageName, $now: ctx.now },
      );
    }
  });
}

export interface PendingUpload {
  readonly imageName: string;
  readonly attempts: number;
}

/** Pictures taken here and not uploaded yet, oldest first. */
export async function pendingUploads(db: Db, limit = 10): Promise<PendingUpload[]> {
  const rows = await db.all<{ image_name: string; attempts: number }>(
    `select image_name, attempts from _image_uploads order by created_at limit $limit`,
    { $limit: limit },
  );
  return rows
    .filter((r) => isImageName(r.image_name))
    .map((r) => ({ imageName: r.image_name, attempts: r.attempts }));
}

export async function markUploaded(db: Db, imageName: string): Promise<void> {
  await db.run(`delete from _image_uploads where image_name = $name`, { $name: imageName });
}

export async function markUploadFailed(db: Db, imageName: string, error: string): Promise<void> {
  await db.run(
    `update _image_uploads set attempts = attempts + 1, last_error = $error where image_name = $name`,
    { $name: imageName, $error: error.slice(0, 300) },
  );
}

/** How many pictures are still waiting to upload (shown on the Backup screen). */
export async function uploadsWaiting(db: Db): Promise<number> {
  const row = await db.first<{ n: number }>(`select count(*) as n from _image_uploads`);
  return row?.n ?? 0;
}

/** Every picture a live product uses, for the download check. */
export async function usedImageNames(db: Db): Promise<string[]> {
  const rows = await db.all<{ image_id: string }>(
    `select distinct image_id from products where image_id is not null and deleted_at is null`,
  );
  return rows.map((r) => r.image_id);
}

/** The picture one product shows, or null. */
export async function productImageId(db: Db, productId: string): Promise<string | null> {
  const row = await db.first<{ image_id: string | null }>(
    `select image_id from products where id = $id`,
    { $id: productId },
  );
  return row?.image_id ?? null;
}
