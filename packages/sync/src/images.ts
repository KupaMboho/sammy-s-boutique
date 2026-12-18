/**
 * Product pictures (ADR-021): the naming, paths and transfer plan shared by the
 * phone and the website. The bytes travel through Supabase Storage, in a private
 * bucket, one folder per business; the product row only carries the file name
 * (`products.image_id`), which syncs like any other column.
 *
 * A picture is never overwritten: a new photo gets a new name, so a device that
 * has not synced yet can never show the wrong picture under an old name.
 */

import type { FetchLike, SupabaseConfig } from "./supabase";

export const PRODUCT_IMAGES_BUCKET = "product-images";

/** Photos are shrunk to this many pixels square before they are stored. */
export const PRODUCT_IMAGE_SIZE = 600;

/** "<uuid>.jpg" and nothing else. */
const IMAGE_NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;
const BUSINESS_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * True for a name this app could have made. The name arrives through sync and
 * becomes part of a file path and a URL, so anything else ("../x", "a/b.jpg",
 * "x.html") is refused rather than used.
 */
export function isImageName(value: unknown): value is string {
  return typeof value === "string" && IMAGE_NAME.test(value);
}

/** The file name for a new picture, from a fresh row id. */
export function imageNameFor(id: string): string {
  const name = `${id.toLowerCase()}.jpg`;
  if (!isImageName(name)) throw new Error(`Not a picture id: ${id}`);
  return name;
}

/** "<business id>/<name>": the business folder is what the storage rules check. */
export function imageObjectPath(businessId: string, imageName: string): string {
  if (!BUSINESS_ID.test(businessId)) throw new Error("Unknown business");
  if (!isImageName(imageName)) throw new Error("Not a picture name");
  return `${businessId}/${imageName}`;
}

function base(config: SupabaseConfig): string {
  return config.url.replace(/\/+$/, "");
}

/** Where a picture is uploaded (POST, no overwrite). */
export function imageUploadUrl(config: SupabaseConfig, objectPath: string): string {
  return `${base(config)}/storage/v1/object/${PRODUCT_IMAGES_BUCKET}/${objectPath}`;
}

/** Where a signed-in device downloads a picture from. */
export function imageDownloadUrl(config: SupabaseConfig, objectPath: string): string {
  return `${base(config)}/storage/v1/object/authenticated/${PRODUCT_IMAGES_BUCKET}/${objectPath}`;
}

/** The headers both transfers send. */
export function storageHeaders(
  config: SupabaseConfig,
  accessToken: string,
): Record<string, string> {
  return { apikey: config.key, Authorization: `Bearer ${accessToken}` };
}

/**
 * Storage answers an upload of a name it already has with 400/409 "Duplicate" or
 * "already exists". Names are never reused, so that means an earlier upload
 * succeeded and only its answer was lost: done.
 */
export function uploadSucceeded(status: number, body: string): boolean {
  if (status >= 200 && status < 300) return true;
  return (status === 400 || status === 409) && /duplicate|already exists/i.test(body);
}

/**
 * Which pictures to fetch: valid names the products use that this device does not
 * have yet, a few at a time so one sync never spends long on pictures.
 */
export function imagesToDownload(
  used: readonly (string | null)[],
  have: ReadonlySet<string>,
  limit = 20,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of used) {
    if (!isImageName(name) || have.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= limit) break;
  }
  return out;
}

/** The signed-in person's business (my_membership), for the picture folder. */
export async function fetchBusinessId(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  accessToken: string,
): Promise<string> {
  const response = await fetchFn(`${base(config)}/rest/v1/rpc/my_membership`, {
    method: "POST",
    headers: { ...storageHeaders(config, accessToken), "Content-Type": "application/json" },
    body: "{}",
  });
  if (!response.ok) throw new Error(`Could not look up the business (${response.status})`);
  const body = (await response.json()) as { business_id?: unknown } | null;
  const id = body?.business_id;
  if (typeof id !== "string" || !BUSINESS_ID.test(id)) {
    throw new Error("This login has no business to store pictures in");
  }
  return id;
}
