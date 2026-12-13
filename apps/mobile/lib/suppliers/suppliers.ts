import type { SupplierForm } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

export interface Supplier {
  readonly id: string;
  readonly name: string;
  readonly country: string | null;
  readonly contactName: string | null;
  readonly phone: string | null;
  readonly notes: string | null;
}

interface Row {
  id: string;
  name: string;
  country: string | null;
  contact_name: string | null;
  phone: string | null;
  notes: string | null;
}

const toSupplier = (r: Row): Supplier => ({
  id: r.id,
  name: r.name,
  country: r.country,
  contactName: r.contact_name,
  phone: r.phone,
  notes: r.notes,
});

export async function listSuppliers(db: Db): Promise<Supplier[]> {
  const rows = await db.all<Row>(
    `select id, name, country, contact_name, phone, notes from suppliers
     where deleted_at is null order by name collate nocase`,
  );
  return rows.map(toSupplier);
}

export async function loadSupplier(db: Db, id: string): Promise<Supplier | null> {
  const row = await db.first<Row>(
    `select id, name, country, contact_name, phone, notes from suppliers
     where id = $id and deleted_at is null`,
    { $id: id },
  );
  return row ? toSupplier(row) : null;
}

/** Creates (id null) or updates a supplier. Currency is ZAR (rule 2). */
export async function saveSupplier(
  db: Db,
  ctx: WriteContext,
  id: string | null,
  form: SupplierForm,
): Promise<string> {
  const fields = {
    name: form.name,
    country: form.country,
    contact_name: form.contactName,
    phone: form.phone,
    notes: form.notes,
  };
  const supplierId = id ?? ctx.newId();
  await db.transaction(async () => {
    if (id) await updateRow(db, ctx, "suppliers", id, fields);
    else
      await insertRow(db, ctx, "suppliers", {
        id: supplierId,
        ...shared(ctx),
        ...fields,
        currency: "ZAR",
      });
  });
  return supplierId;
}
