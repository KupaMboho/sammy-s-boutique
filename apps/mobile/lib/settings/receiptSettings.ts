import type { Db } from "../db/port";
import { type WriteContext, updateRow } from "../db/writeLocal";
import { type BusinessDetails, loadBusiness } from "../sales/loadSale";

export { loadBusiness };

/** Saves what the receipt header and footer say. Last write wins across devices. */
export async function saveBusiness(
  db: Db,
  ctx: WriteContext,
  details: BusinessDetails,
): Promise<void> {
  const name = details.name.trim();
  if (!name) throw new Error("Business name is required");
  const row = await db.first<{ id: string }>(
    "select id from settings where deleted_at is null limit 1",
  );
  if (!row) throw new Error("Settings are missing; restart the app");
  await db.transaction(() =>
    updateRow(db, ctx, "settings", row.id, {
      business_name: name,
      tagline: details.tagline?.trim() ?? "",
      phone: details.phone?.trim() || null,
      receipt_footer: details.footer?.trim() || null,
    }),
  );
}
