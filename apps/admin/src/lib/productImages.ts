import {
  PRODUCT_IMAGES_BUCKET,
  PRODUCT_IMAGE_SIZE,
  imageNameFor,
  imageObjectPath,
  isImageName,
} from "@sammys/sync";
import { useQuery } from "@tanstack/react-query";
import { v7 as uuidv7 } from "uuid";
import { supabase } from "./supabase";

/** Website side of product pictures (ADR-021). */

/** Phone photos can be large; anything bigger than this is refused before resizing. */
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

/** The centred square to crop from a w × h picture. */
export function squareCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
}

/** Why a chosen file cannot be used, or null. */
export function fileProblem(file: { readonly type: string; readonly size: number }): string | null {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return "Choose a JPEG, PNG or WebP picture.";
  if (file.size > MAX_SOURCE_BYTES) return "That picture is too big. Choose one under 20 MB.";
  return null;
}

/** Crops the picture square and shrinks it to a small JPEG, like the phone does. */
export async function shrinkPicture(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { sx, sy, side } = squareCrop(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = PRODUCT_IMAGE_SIZE;
    canvas.height = PRODUCT_IMAGE_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot resize pictures.");
    context.drawImage(bitmap, sx, sy, side, side, 0, 0, PRODUCT_IMAGE_SIZE, PRODUCT_IMAGE_SIZE);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not make the picture."))),
        "image/jpeg",
        0.7,
      ),
    );
  } finally {
    bitmap.close();
  }
}

/** Uploads a picture under a new name and returns that name. Pictures are never overwritten. */
export async function uploadPicture(businessId: string, file: Blob): Promise<string> {
  const name = imageNameFor(uuidv7());
  const { error } = await supabase.storage
    .from(PRODUCT_IMAGES_BUCKET)
    .upload(imageObjectPath(businessId, name), await shrinkPicture(file), {
      contentType: "image/jpeg",
      upsert: false,
      cacheControl: "31536000",
    });
  if (error) throw new Error(`The picture did not upload: ${error.message}`);
  return name;
}

const URL_LIFETIME_S = 60 * 60;

/**
 * Short-lived links for the pictures on screen (the bucket is private). Missing
 * pictures (still on a phone waiting to upload) simply have no link.
 */
export function usePictureUrls(businessId: string | undefined, names: readonly (string | null)[]) {
  const wanted = [...new Set(names.filter(isImageName))].sort();
  return useQuery({
    queryKey: ["picture-urls", businessId, wanted],
    enabled: Boolean(businessId) && wanted.length > 0,
    staleTime: (URL_LIFETIME_S - 10 * 60) * 1000,
    queryFn: async () => {
      const paths = wanted.map((n) => imageObjectPath(businessId ?? "", n));
      const { data, error } = await supabase.storage
        .from(PRODUCT_IMAGES_BUCKET)
        .createSignedUrls(paths, URL_LIFETIME_S);
      if (error) throw error;
      const out = new Map<string, string>();
      for (const item of data ?? []) {
        const name = item.path?.split("/").pop();
        if (name && item.signedUrl && !item.error) out.set(name, item.signedUrl);
      }
      return out;
    },
  });
}
