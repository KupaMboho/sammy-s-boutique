import { supabase } from "../supabase";

/**
 * Public URL for a catalogue photo, or null when the variant has none.
 *
 * `product-images` is a deliberately public-read bucket (see
 * 20260827090000_variant_images.sql) precisely so this can be a plain URL an
 * <Image> can load — building it is pure string work with no network call, so
 * this stays safe to call while rendering and while offline. Whether the image
 * then actually loads is the caller's problem to degrade gracefully around: on
 * a cold cache with no signal there is no photo, which is exactly why every
 * call site needs a real placeholder rather than an empty box.
 */
export function variantImageUrl(imagePath: string | null | undefined): string | null {
  if (!imagePath) return null;
  const { data } = supabase.storage.from("product-images").getPublicUrl(imagePath);
  return data.publicUrl || null;
}
