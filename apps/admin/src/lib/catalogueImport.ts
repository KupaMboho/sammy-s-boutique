/**
 * Turning an import plan into database writes.
 *
 * `packages/core` works out *what* a CSV would do — that part is pure and
 * tested. This module does the half that needs a database: reading the existing
 * rows so the diff has something to compare against, and resolving the
 * human-typed references in a CSV ("WITS", "Gowns / Bachelor Gown") into the
 * uuids the tables actually store.
 *
 * One adapter per template. Each has exactly two jobs — load, and apply — so a
 * new template is a new entry here and nothing else.
 *
 * Applying is deliberately not transactional across tables, because PostgREST
 * offers no multi-statement transaction. What protects the data instead is that
 * nothing is applied at all unless the whole plan is clean: the dry run has
 * already checked every row, so an apply that fails part way is a server error,
 * not a bad file. Re-running the same file after one finishes what it started —
 * every write here is an idempotent upsert on the same natural key.
 */

import type { EntityRecord, ExistingRow, ImportPlan } from "@sammys/core";
import { supabase } from "./supabase";

export interface ApplyResult {
  readonly created: number;
  readonly updated: number;
  /** Anything the file could not do, named so the user can act on it. */
  readonly warnings: readonly string[];
}

export interface EntityAdapter {
  /** Rows already in the database, shaped like the template's columns. */
  loadExisting(storeId: string): Promise<ExistingRow[]>;
  apply(plan: ImportPlan, storeId: string): Promise<ApplyResult>;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;
const num = (value: unknown): number | null => (typeof value === "number" ? value : null);
const bool = (value: unknown): boolean | null => (typeof value === "boolean" ? value : null);

/**
 * The rows a plan would actually write: creates and updates only.
 *
 * Superseded rows are deliberately skipped — a later row in the file has the
 * same natural key and wins, so writing this one first would be a wasted round
 * trip that the next one overwrites. No-change rows are skipped too, which is
 * what makes re-running the same file free.
 */
function changedRows(plan: ImportPlan) {
  return plan.rows.filter((row) => row.outcome === "create" || row.outcome === "update");
}

function countOf(plan: ImportPlan) {
  return {
    created: plan.rows.filter((r) => r.outcome === "create").length,
    updated: plan.rows.filter((r) => r.outcome === "update").length,
  };
}

// ---------------------------------------------------------------------------
// Lookups. Each returns a map from the human-typed key to a uuid.
// ---------------------------------------------------------------------------

async function institutionsByShortName(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("institutions").select("id, short_name, name");
  if (error) throw error;
  const map = new Map<string, string>();
  for (const row of data) {
    if (row.short_name) map.set(row.short_name.trim().toLowerCase(), row.id);
    map.set(row.name.trim().toLowerCase(), row.id);
  }
  return map;
}

async function priceGroupsByCode(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("institution_price_groups").select("id, code");
  if (error) throw error;
  return new Map(data.map((row) => [row.code.trim().toLowerCase(), row.id]));
}

/**
 * Variants by SKU, carrying the branch each belongs to.
 *
 * `storeId` is nullable because the catalogue is shared: a variant with no
 * branch is sold by every shop. A price list item for such a variant is shared
 * too, so the null propagates rather than being replaced with a branch that
 * would narrow the price to one shop.
 */
async function variantsBySku(): Promise<Map<string, { id: string; storeId: string | null }>> {
  const { data, error } = await supabase.from("product_variants").select("id, sku, store_id");
  if (error) throw error;
  const map = new Map<string, { id: string; storeId: string | null }>();
  for (const row of data) {
    if (row.sku) map.set(row.sku.trim().toLowerCase(), { id: row.id, storeId: row.store_id });
  }
  return map;
}

/**
 * Branches by trading name.
 *
 * `stores` carries no short code, so the trading name is the only thing a
 * person can type that identifies a branch. Adding a code column purely for
 * CSVs would be a schema change to save some typing; matching the name they
 * already know is enough.
 */
async function storesByName(): Promise<Map<string, string>> {
  const { data, error } = await supabase.from("stores").select("id, trading_name");
  if (error) throw error;
  return new Map(data.map((row) => [row.trading_name.trim().toLowerCase(), row.id]));
}

// ---------------------------------------------------------------------------
// Institutions
// ---------------------------------------------------------------------------

const institutionsAdapter: EntityAdapter = {
  async loadExisting() {
    const [{ data, error }, groups] = await Promise.all([
      supabase.from("institutions").select("id, name, short_name, type, price_group_id, is_active, notes"),
      supabase.from("institution_price_groups").select("id, code"),
    ]);
    if (error) throw error;
    if (groups.error) throw groups.error;
    const codeById = new Map(groups.data.map((row) => [row.id, row.code]));

    return data.map((row) => ({
      id: row.id,
      values: {
        name: row.name,
        short_name: row.short_name,
        type: row.type,
        price_group_code: row.price_group_id === null ? null : (codeById.get(row.price_group_id) ?? null),
        is_active: row.is_active,
        notes: row.notes,
      } satisfies EntityRecord,
    }));
  },

  async apply(plan) {
    const groups = await priceGroupsByCode();
    const warnings: string[] = [];

    for (const row of changedRows(plan)) {
      const code = text(row.values.price_group_code);
      let groupId: string | null = null;
      if (code !== null) {
        groupId = groups.get(code.toLowerCase()) ?? null;
        if (groupId === null) {
          warnings.push(`Line ${row.lineNumber}: no price group with the code "${code}" — left ungrouped.`);
        }
      }

      const payload = {
        name: text(row.values.name) ?? "",
        short_name: text(row.values.short_name),
        type: row.values.type as never,
        price_group_id: groupId,
        is_active: bool(row.values.is_active) ?? true,
        notes: text(row.values.notes),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("institutions").insert(payload)
          : await supabase.from("institutions").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    return { ...countOf(plan), warnings };
  },
};

// ---------------------------------------------------------------------------
// Faculties
// ---------------------------------------------------------------------------

const facultiesAdapter: EntityAdapter = {
  async loadExisting() {
    const [{ data, error }, { data: institutions, error: instError }] = await Promise.all([
      supabase.from("faculties").select("id, institution_id, name, colour_name, colour_hex, is_active, notes"),
      supabase.from("institutions").select("id, short_name, name"),
    ]);
    if (error) throw error;
    if (instError) throw instError;
    const shortById = new Map(institutions.map((row) => [row.id, row.short_name ?? row.name]));

    return data.map((row) => ({
      id: row.id,
      values: {
        institution_short_name: shortById.get(row.institution_id) ?? null,
        faculty_name: row.name,
        colour_name: row.colour_name,
        colour_hex: row.colour_hex,
        is_active: row.is_active,
        notes: row.notes,
      } satisfies EntityRecord,
    }));
  },

  async apply(plan) {
    const institutions = await institutionsByShortName();
    const warnings: string[] = [];
    let skipped = 0;

    for (const row of changedRows(plan)) {
      const shortName = text(row.values.institution_short_name);
      const institutionId = shortName === null ? null : (institutions.get(shortName.toLowerCase()) ?? null);
      if (institutionId === null) {
        warnings.push(`Line ${row.lineNumber}: no institution named "${shortName ?? ""}" — row skipped.`);
        skipped += 1;
        continue;
      }

      const payload = {
        institution_id: institutionId,
        name: text(row.values.faculty_name) ?? "",
        colour_name: text(row.values.colour_name),
        colour_hex: text(row.values.colour_hex),
        is_active: bool(row.values.is_active) ?? true,
        notes: text(row.values.notes),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("faculties").insert(payload)
          : await supabase.from("faculties").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    const counts = countOf(plan);
    return { created: counts.created - skipped, updated: counts.updated, warnings };
  },
};

// ---------------------------------------------------------------------------
// Regalia specifications
// ---------------------------------------------------------------------------

const specsAdapter: EntityAdapter = {
  async loadExisting() {
    const [{ data, error }, { data: institutions, error: instError }] = await Promise.all([
      supabase
        .from("institution_regalia_specs")
        .select("id, institution_id, academic_level, garment_type, qualification_code, spec_text, colour_codes, source"),
      supabase.from("institutions").select("id, short_name, name"),
    ]);
    if (error) throw error;
    if (instError) throw instError;
    const shortById = new Map(institutions.map((row) => [row.id, row.short_name ?? row.name]));

    return data.map((row) => ({
      id: row.id,
      values: {
        institution_short_name: shortById.get(row.institution_id) ?? null,
        academic_level: row.academic_level,
        garment_type: row.garment_type,
        qualification_code: row.qualification_code,
        spec_text: row.spec_text,
        colour_codes: row.colour_codes,
        source: row.source,
      } satisfies EntityRecord,
    }));
  },

  async apply(plan) {
    const institutions = await institutionsByShortName();
    const warnings: string[] = [];
    let skipped = 0;

    for (const row of changedRows(plan)) {
      const shortName = text(row.values.institution_short_name);
      const institutionId = shortName === null ? null : (institutions.get(shortName.toLowerCase()) ?? null);
      if (institutionId === null) {
        warnings.push(`Line ${row.lineNumber}: no institution named "${shortName ?? ""}" — row skipped.`);
        skipped += 1;
        continue;
      }

      const payload = {
        institution_id: institutionId,
        academic_level: text(row.values.academic_level),
        garment_type: text(row.values.garment_type),
        qualification_code: text(row.values.qualification_code),
        spec_text: text(row.values.spec_text) ?? "",
        colour_codes: text(row.values.colour_codes),
        source: text(row.values.source),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("institution_regalia_specs").insert(payload)
          : await supabase.from("institution_regalia_specs").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    const counts = countOf(plan);
    return { created: counts.created - skipped, updated: counts.updated, warnings };
  },
};

// ---------------------------------------------------------------------------
// Products. Creates the category if the file names one that does not exist —
// a category is only a label, so refusing the whole file over a missing one
// would be pedantry.
// ---------------------------------------------------------------------------

const productsAdapter: EntityAdapter = {
  async loadExisting() {
    const [{ data, error }, { data: categories, error: catError }] = await Promise.all([
      supabase
        .from("products")
        .select("id, category_id, name, is_sellable, is_hireable, tax_class, is_active, description")
        ,
      supabase.from("categories").select("id, name"),
    ]);
    if (error) throw error;
    if (catError) throw catError;
    const nameById = new Map(categories.map((row) => [row.id, row.name]));

    return data.map((row) => ({
      id: row.id,
      values: {
        category_name: row.category_id === null ? null : (nameById.get(row.category_id) ?? null),
        product_name: row.name,
        is_sellable: row.is_sellable,
        is_hireable: row.is_hireable,
        tax_class: row.tax_class,
        is_active: row.is_active,
        description: row.description,
      } satisfies EntityRecord,
    }));
  },

  async apply(plan, storeId) {
    const { data: categories, error: catError } = await supabase
      .from("categories")
      .select("id, name")
      ;
    if (catError) throw catError;
    const byName = new Map(categories.map((row) => [row.name.trim().toLowerCase(), row.id]));
    const warnings: string[] = [];

    for (const row of changedRows(plan)) {
      const categoryName = text(row.values.category_name);
      let categoryId: string | null = null;
      if (categoryName !== null) {
        categoryId = byName.get(categoryName.toLowerCase()) ?? null;
        if (categoryId === null) {
          const { data: created, error } = await supabase
            .from("categories")
            .insert({ store_id: storeId, name: categoryName })
            .select("id")
            .single();
          if (error) throw error;
          categoryId = created.id;
          byName.set(categoryName.toLowerCase(), categoryId);
          warnings.push(`Created the category "${categoryName}".`);
        }
      }

      const payload = {
        store_id: storeId,
        category_id: categoryId,
        name: text(row.values.product_name) ?? "",
        is_sellable: bool(row.values.is_sellable) ?? true,
        is_hireable: bool(row.values.is_hireable) ?? false,
        tax_class: (row.values.tax_class ?? "standard") as never,
        is_active: bool(row.values.is_active) ?? true,
        description: text(row.values.description),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("products").insert(payload)
          : await supabase.from("products").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    return { ...countOf(plan), warnings };
  },
};

// ---------------------------------------------------------------------------
// Product variants
// ---------------------------------------------------------------------------

const variantsAdapter: EntityAdapter = {
  async loadExisting() {
    const [variants, products, categories, faculties] = await Promise.all([
      supabase
        .from("product_variants")
        .select(
          "id, product_id, sku, size, academic_level, colour, fabric, type, garment_type, hood_style, trim, faculty_id, is_made_to_order, is_stock_tracked, sale_price_cents, hire_price_cents, deposit_cents, replacement_value_cents, reorder_point, is_active",
        )
        ,
      supabase.from("products").select("id, name, category_id"),
      supabase.from("categories").select("id, name"),
      supabase.from("faculties").select("id, name, institution_id"),
    ]);
    if (variants.error) throw variants.error;
    if (products.error) throw products.error;
    if (categories.error) throw categories.error;
    if (faculties.error) throw faculties.error;

    const categoryName = new Map(categories.data.map((row) => [row.id, row.name]));
    const product = new Map(products.data.map((row) => [row.id, row]));
    const faculty = new Map(faculties.data.map((row) => [row.id, row]));

    return variants.data.map((row) => {
      const parent = product.get(row.product_id);
      const fac = row.faculty_id === null ? undefined : faculty.get(row.faculty_id);
      return {
        id: row.id,
        values: {
          sku: row.sku,
          category_name: parent?.category_id ? (categoryName.get(parent.category_id) ?? null) : null,
          product_name: parent?.name ?? null,
          garment_type: row.garment_type,
          academic_level: row.academic_level,
          size: row.size,
          type: row.type,
          fabric: row.fabric,
          colour: row.colour,
          hood_style: row.hood_style,
          trim: row.trim,
          faculty_institution_short_name: null,
          faculty_name: fac?.name ?? null,
          is_made_to_order: row.is_made_to_order,
          is_stock_tracked: row.is_stock_tracked,
          sale_price: row.sale_price_cents,
          hire_price: row.hire_price_cents,
          deposit: row.deposit_cents,
          replacement_value: row.replacement_value_cents,
          reorder_point: row.reorder_point,
          is_active: row.is_active,
        } satisfies EntityRecord,
      };
    });
  },

  async apply(plan, storeId) {
    const [products, categories, institutions, faculties] = await Promise.all([
      supabase.from("products").select("id, name, category_id"),
      supabase.from("categories").select("id, name"),
      institutionsByShortName(),
      supabase.from("faculties").select("id, name, institution_id"),
    ]);
    if (products.error) throw products.error;
    if (categories.error) throw categories.error;
    if (faculties.error) throw faculties.error;

    const categoryName = new Map(categories.data.map((row) => [row.id, row.name.trim().toLowerCase()]));
    const productKey = new Map(
      products.data.map((row) => [
        `${row.category_id ? (categoryName.get(row.category_id) ?? "") : ""}|${row.name.trim().toLowerCase()}`,
        row.id,
      ]),
    );
    const facultyKey = new Map(
      faculties.data.map((row) => [`${row.institution_id}|${row.name.trim().toLowerCase()}`, row.id]),
    );

    const warnings: string[] = [];
    let skipped = 0;

    for (const row of changedRows(plan)) {
      const category = (text(row.values.category_name) ?? "").toLowerCase();
      const product = (text(row.values.product_name) ?? "").toLowerCase();
      const productId = productKey.get(`${category}|${product}`) ?? null;
      if (productId === null) {
        warnings.push(
          `Line ${row.lineNumber}: no product "${text(row.values.product_name) ?? ""}" in "${text(row.values.category_name) ?? ""}" — import the products file first. Row skipped.`,
        );
        skipped += 1;
        continue;
      }

      let facultyId: string | null = null;
      const facultyInstitution = text(row.values.faculty_institution_short_name);
      const facultyNameValue = text(row.values.faculty_name);
      if (facultyInstitution !== null && facultyNameValue !== null) {
        const institutionId = institutions.get(facultyInstitution.toLowerCase());
        facultyId =
          institutionId === undefined
            ? null
            : (facultyKey.get(`${institutionId}|${facultyNameValue.toLowerCase()}`) ?? null);
        if (facultyId === null) {
          warnings.push(
            `Line ${row.lineNumber}: no faculty "${facultyNameValue}" at ${facultyInstitution} — the variant was saved without one.`,
          );
        }
      }

      const payload = {
        store_id: storeId,
        product_id: productId,
        sku: text(row.values.sku),
        size: text(row.values.size),
        academic_level: text(row.values.academic_level),
        colour: text(row.values.colour),
        fabric: text(row.values.fabric),
        type: text(row.values.type),
        garment_type: row.values.garment_type as never,
        hood_style: row.values.hood_style as never,
        trim: row.values.trim as never,
        faculty_id: facultyId,
        is_made_to_order: bool(row.values.is_made_to_order) ?? false,
        is_stock_tracked: bool(row.values.is_stock_tracked) ?? true,
        // Prices pass straight through, nulls included. A null here means the
        // variant sets no price of its own — never zero.
        sale_price_cents: num(row.values.sale_price),
        hire_price_cents: num(row.values.hire_price),
        deposit_cents: num(row.values.deposit),
        replacement_value_cents: num(row.values.replacement_value),
        reorder_point: num(row.values.reorder_point) ?? 0,
        is_active: bool(row.values.is_active) ?? true,
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("product_variants").insert(payload)
          : await supabase.from("product_variants").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    const counts = countOf(plan);
    return { created: counts.created - skipped, updated: counts.updated, warnings };
  },
};

// ---------------------------------------------------------------------------
// Price list items. Creates the list and its scope from the columns that
// describe it, because a price list with no rows is not worth a separate file.
// ---------------------------------------------------------------------------

const priceListItemsAdapter: EntityAdapter = {
  async loadExisting() {
    const [items, lists, scopes, variants, groups] = await Promise.all([
      supabase.from("price_list_items").select("id, price_list_id, variant_id, sale_price_cents, hire_price_cents, deposit_cents"),
      supabase.from("price_lists").select("id, name, store_id, effective_from, effective_to"),
      supabase.from("price_list_scopes").select("price_list_id, scope_type, scope_id"),
      supabase.from("product_variants").select("id, sku"),
      supabase.from("institution_price_groups").select("id, code"),
    ]);
    if (items.error) throw items.error;
    if (lists.error) throw lists.error;
    if (scopes.error) throw scopes.error;
    if (variants.error) throw variants.error;
    if (groups.error) throw groups.error;

    const listById = new Map(lists.data.map((row) => [row.id, row]));
    const scopeByList = new Map(scopes.data.map((row) => [row.price_list_id, row]));
    const skuById = new Map(variants.data.map((row) => [row.id, row.sku]));
    const groupCode = new Map(groups.data.map((row) => [row.id, row.code]));

    return items.data.map((row) => {
      const list = listById.get(row.price_list_id);
      const scope = scopeByList.get(row.price_list_id);
      return {
        id: row.id,
        values: {
          price_list_name: list?.name ?? null,
          branch_name: null,
          scope_type: scope?.scope_type ?? null,
          scope_value: scope?.scope_id ? (groupCode.get(scope.scope_id) ?? null) : null,
          effective_from: list?.effective_from?.slice(0, 10) ?? null,
          effective_to: list?.effective_to?.slice(0, 10) ?? null,
          sku: skuById.get(row.variant_id) ?? null,
          sale_price: row.sale_price_cents,
          hire_price: row.hire_price_cents,
          deposit: row.deposit_cents,
        } satisfies EntityRecord,
      };
    });
  },

  async apply(plan) {
    const [variants, groups, institutions, stores] = await Promise.all([
      variantsBySku(),
      priceGroupsByCode(),
      institutionsByShortName(),
      storesByName(),
    ]);
    const { data: existingLists, error: listError } = await supabase.from("price_lists").select("id, name");
    if (listError) throw listError;
    const listByName = new Map(existingLists.map((row) => [row.name.trim().toLowerCase(), row.id]));

    const warnings: string[] = [];
    let skipped = 0;

    for (const row of changedRows(plan)) {
      const listName = text(row.values.price_list_name);
      if (listName === null) continue;

      let listId = listByName.get(listName.toLowerCase()) ?? null;
      if (listId === null) {
        const branchCode = text(row.values.branch_name);
        const storeId = branchCode === null ? null : (stores.get(branchCode.toLowerCase()) ?? null);
        if (branchCode !== null && storeId === null) {
          warnings.push(`Line ${row.lineNumber}: no branch with the code "${branchCode}" — the list was made shared.`);
        }

        const { data: created, error } = await supabase
          .from("price_lists")
          .insert({
            // Null store_id means every branch, present and future — the normal
            // case, and what a blank branch_name asks for.
            store_id: storeId,
            name: listName,
            effective_from: text(row.values.effective_from) ?? new Date().toISOString().slice(0, 10),
            effective_to: text(row.values.effective_to),
            is_active: true,
          })
          .select("id")
          .single();
        if (error) throw error;
        listId = created.id;
        listByName.set(listName.toLowerCase(), listId);

        const scopeType = text(row.values.scope_type) ?? "global";
        const scopeValue = text(row.values.scope_value);
        let scopeId: string | null = null;
        if (scopeType === "institution_group" && scopeValue !== null) {
          scopeId = groups.get(scopeValue.toLowerCase()) ?? null;
        } else if (scopeType === "institution" && scopeValue !== null) {
          scopeId = institutions.get(scopeValue.toLowerCase()) ?? null;
        }
        if (scopeType !== "global" && scopeId === null) {
          warnings.push(
            `Line ${row.lineNumber}: could not find "${scopeValue ?? ""}" for scope ${scopeType} — "${listName}" was made global, so it applies to everyone. Fix it in Pricing before relying on it.`,
          );
        }

        const { error: scopeError } = await supabase.from("price_list_scopes").insert({
          price_list_id: listId,
          scope_type: (scopeId === null ? "global" : scopeType) as never,
          scope_id: scopeId,
        });
        if (scopeError) throw scopeError;
        warnings.push(`Created the price list "${listName}".`);
      }

      const sku = text(row.values.sku);
      const variant = sku === null ? undefined : variants.get(sku.toLowerCase());
      if (variant === undefined) {
        warnings.push(`Line ${row.lineNumber}: no variant with the SKU "${sku ?? ""}" — import the variants file first. Row skipped.`);
        skipped += 1;
        continue;
      }

      const payload = {
        price_list_id: listId,
        variant_id: variant.id,
        store_id: variant.storeId,
        sale_price_cents: num(row.values.sale_price),
        hire_price_cents: num(row.values.hire_price),
        deposit_cents: num(row.values.deposit),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("price_list_items").insert(payload)
          : await supabase.from("price_list_items").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    const counts = countOf(plan);
    return { created: counts.created - skipped, updated: counts.updated, warnings };
  },
};

// ---------------------------------------------------------------------------
// Quantity tiers
// ---------------------------------------------------------------------------

const tiersAdapter: EntityAdapter = {
  async loadExisting() {
    const [tiers, items, lists, variants] = await Promise.all([
      supabase.from("price_list_item_tiers").select("id, price_list_item_id, min_qty, sale_price_cents"),
      supabase.from("price_list_items").select("id, price_list_id, variant_id"),
      supabase.from("price_lists").select("id, name"),
      supabase.from("product_variants").select("id, sku"),
    ]);
    if (tiers.error) throw tiers.error;
    if (items.error) throw items.error;
    if (lists.error) throw lists.error;
    if (variants.error) throw variants.error;

    const itemById = new Map(items.data.map((row) => [row.id, row]));
    const listName = new Map(lists.data.map((row) => [row.id, row.name]));
    const sku = new Map(variants.data.map((row) => [row.id, row.sku]));

    return tiers.data.map((row) => {
      const item = itemById.get(row.price_list_item_id);
      return {
        id: row.id,
        values: {
          price_list_name: item ? (listName.get(item.price_list_id) ?? null) : null,
          sku: item ? (sku.get(item.variant_id) ?? null) : null,
          min_qty: row.min_qty,
          sale_price: row.sale_price_cents,
        } satisfies EntityRecord,
      };
    });
  },

  async apply(plan) {
    const [items, lists, variants] = await Promise.all([
      supabase.from("price_list_items").select("id, price_list_id, variant_id"),
      supabase.from("price_lists").select("id, name"),
      supabase.from("product_variants").select("id, sku"),
    ]);
    if (items.error) throw items.error;
    if (lists.error) throw lists.error;
    if (variants.error) throw variants.error;

    const listByName = new Map(lists.data.map((row) => [row.name.trim().toLowerCase(), row.id]));
    const variantBySku = new Map(
      variants.data.filter((row) => row.sku !== null).map((row) => [row.sku!.trim().toLowerCase(), row.id]),
    );
    const itemKey = new Map(items.data.map((row) => [`${row.price_list_id}|${row.variant_id}`, row.id]));

    const warnings: string[] = [];
    let skipped = 0;

    for (const row of changedRows(plan)) {
      const listId = listByName.get((text(row.values.price_list_name) ?? "").toLowerCase());
      const variantId = variantBySku.get((text(row.values.sku) ?? "").toLowerCase());
      const itemId = listId && variantId ? itemKey.get(`${listId}|${variantId}`) : undefined;
      if (itemId === undefined) {
        warnings.push(
          `Line ${row.lineNumber}: "${text(row.values.sku) ?? ""}" is not priced on "${text(row.values.price_list_name) ?? ""}" — import the price list items first. Row skipped.`,
        );
        skipped += 1;
        continue;
      }

      const payload = {
        price_list_item_id: itemId,
        min_qty: num(row.values.min_qty) ?? 1,
        sale_price_cents: num(row.values.sale_price),
      };

      const { error } =
        row.existingId === null
          ? await supabase.from("price_list_item_tiers").insert(payload)
          : await supabase.from("price_list_item_tiers").update(payload).eq("id", row.existingId);
      if (error) throw error;
    }

    const counts = countOf(plan);
    return { created: counts.created - skipped, updated: counts.updated, warnings };
  },
};

// ---------------------------------------------------------------------------
// Stock counts. Writes movements, never levels — see ADR-021.
// ---------------------------------------------------------------------------

const stockCountsAdapter: EntityAdapter = {
  async loadExisting() {
    const [levels, variants, stores] = await Promise.all([
      supabase.from("stock_levels").select("store_id, variant_id, qty_on_hand, qty_reserved, qty_on_hire, qty_available"),
      supabase.from("product_variants").select("id, sku"),
      supabase.from("stores").select("id, trading_name"),
    ]);
    if (levels.error) throw levels.error;
    if (variants.error) throw variants.error;
    if (stores.error) throw stores.error;

    const sku = new Map(variants.data.map((row) => [row.id, row.sku]));
    const code = new Map(stores.data.map((row) => [row.id, row.trading_name]));

    return levels.data.map((row) => ({
      id: `${row.store_id}:${row.variant_id}`,
      values: {
        sku: sku.get(row.variant_id) ?? null,
        branch_name: code.get(row.store_id) ?? null,
        // The counted quantity is what the file asserts; the system's own
        // figure is the read-only column beside it. Seeding qty_counted from
        // qty_on_hand here means a re-import of an untouched export is a
        // no-change, rather than a page of adjustments to zero.
        qty_counted: row.qty_on_hand,
        reason: null,
        qty_on_hand: row.qty_on_hand,
        qty_reserved: row.qty_reserved,
        qty_on_hire: row.qty_on_hire,
        qty_available: row.qty_available,
      } satisfies EntityRecord,
    }));
  },

  async apply(plan) {
    const [variants, stores] = await Promise.all([variantsBySku(), storesByName()]);
    const { data: levels, error: levelError } = await supabase
      .from("stock_levels")
      .select("store_id, variant_id, qty_on_hand");
    if (levelError) throw levelError;
    const onHand = new Map(levels.map((row) => [`${row.store_id}|${row.variant_id}`, row.qty_on_hand]));

    const warnings: string[] = [];
    const movements: {
      store_id: string;
      variant_id: string;
      reason: "stocktake";
      qty_delta: number;
      note: string | null;
      occurred_at: string;
    }[] = [];

    for (const row of changedRows(plan)) {
      const sku = text(row.values.sku);
      const branch = text(row.values.branch_name);
      const variant = sku === null ? undefined : variants.get(sku.toLowerCase());
      const storeId = branch === null ? undefined : stores.get(branch.toLowerCase());

      if (variant === undefined || storeId === undefined) {
        warnings.push(
          `Line ${row.lineNumber}: could not find ${variant === undefined ? `SKU "${sku ?? ""}"` : `branch "${branch ?? ""}"`} — row skipped.`,
        );
        continue;
      }

      const counted = num(row.values.qty_counted);
      if (counted === null) continue;

      const current = onHand.get(`${storeId}|${variant.id}`) ?? 0;
      const delta = counted - current;
      // A count that agrees with the system produces no movement. An empty
      // ledger row is noise, and it would make every count look like a change.
      if (delta === 0) continue;

      movements.push({
        store_id: storeId,
        variant_id: variant.id,
        reason: "stocktake",
        qty_delta: delta,
        note: text(row.values.reason) ?? "Stock count imported from CSV",
        occurred_at: new Date().toISOString(),
      });
    }

    if (movements.length > 0) {
      const { error } = await supabase.from("stock_movements").insert(movements);
      if (error) throw error;
    }

    return {
      created: movements.length,
      updated: 0,
      warnings: [
        ...warnings,
        movements.length === 0
          ? "Every counted quantity already matched the system, so no adjustment was needed."
          : `${movements.length} adjustment movement${movements.length === 1 ? "" : "s"} written. Levels follow from the ledger.`,
      ],
    };
  },
};

export const ADAPTERS: Readonly<Record<string, EntityAdapter>> = {
  institutions: institutionsAdapter,
  faculties: facultiesAdapter,
  regalia_specs: specsAdapter,
  products: productsAdapter,
  product_variants: variantsAdapter,
  price_list_items: priceListItemsAdapter,
  price_list_item_tiers: tiersAdapter,
  stock_counts: stockCountsAdapter,
};

export function adapterFor(entity: string): EntityAdapter {
  const adapter = ADAPTERS[entity];
  if (adapter === undefined) throw new Error(`No importer for "${entity}"`);
  return adapter;
}
