import { supabase } from "./supabase";

/** Postgres foreign_key_violation. */
const FK_VIOLATION = "23503";

export type DeleteOutcome = { deleted: true } | { deleted: false; reason: string };

/**
 * "Correct a mistake" needs a real delete, not a euphemism — but only when nothing
 * depends on the row yet. Every table this covers (categories, products,
 * product_variants, damage_fee_tiers) is referenced with ON DELETE RESTRICT
 * everywhere it matters (stock movements, transaction lines, hire return line
 * events, other catalogue rows) — see DECISIONS.md / migrations 20260827090100
 * and 20260827100000. That makes the database itself the single source of truth
 * for "is this safe to remove," rather than an app-level pre-check that could
 * drift from the real constraints: attempt the delete, and if Postgres refuses
 * because something references this row, fall back to deactivating it instead
 * of surfacing a raw constraint error.
 */
export async function deleteOrDeactivate(
  table: "categories" | "products" | "product_variants" | "damage_fee_tiers",
  id: string,
): Promise<DeleteOutcome> {
  const { error: deleteError } = await supabase.from(table).delete().eq("id", id);
  if (!deleteError) return { deleted: true };

  if (deleteError.code !== FK_VIOLATION) throw deleteError;

  const { error: deactivateError } = await supabase.from(table).update({ is_active: false }).eq("id", id);
  if (deactivateError) throw deactivateError;

  return { deleted: false, reason: "This item is already in use elsewhere, so it was deactivated instead of deleted." };
}

export async function reactivate(
  table: "categories" | "products" | "product_variants" | "damage_fee_tiers",
  id: string,
): Promise<void> {
  const { error } = await supabase.from(table).update({ is_active: true }).eq("id", id);
  if (error) throw error;

  // Bringing a product back brings its sizes back with it.
  //
  // Deactivating a product retires its variants in the database (migration
  // 20260913090000), because a size cannot be sellable when the product is
  // not. That cascade is deliberately one-way: the trigger must not resurrect
  // a size somebody retired on its own. So the other direction is done here,
  // where "the user pressed Reactivate on this product" is known — otherwise a
  // reactivated product would come back with nothing to sell and look broken.
  if (table === "products") {
    const { error: variantError } = await supabase
      .from("product_variants")
      .update({ is_active: true })
      .eq("product_id", id);
    if (variantError) throw variantError;
  }
}
