import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  type CategoryKey,
  type ProductFormInput,
  can,
  fieldErrors,
  formatCents,
  formatZar,
  isCategoryKey,
  productFormSchema,
  stockByProduct,
  stockFor,
} from "@sammys/core";
import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type FormEvent, useMemo, useState } from "react";
import { ProductThumb } from "../components/ProductThumb";
import {
  Badge,
  Button,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Modal,
  PageHeader,
  Select,
  Table,
  TextInput,
  td,
  tdNum,
} from "../components/ui";
import { useAuth } from "../lib/auth";
import { useSave, useTable } from "../lib/data";
import { usd } from "../lib/format";
import { fileProblem, uploadPicture, usePictureUrls } from "../lib/productImages";
import { activeRule, productChanges } from "../lib/productWrites";
import type { Category, Movement, PriceRule, Product } from "../lib/rows";
import { isLive, productName } from "../lib/rows";
import { updateOf } from "../lib/write";

type Filter = "active" | "review" | "inactive" | "all";

export function Products() {
  const { membership } = useAuth();
  const showCosts = can(membership?.role, "view_costs");
  const products = useTable<Product>("products");
  const categories = useTable<Category>("categories");
  const rules = useTable<PriceRule>("price_rules");
  const movements = useTable<Movement>("stock_movements");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("active");
  const [editing, setEditing] = useState<Product | "new" | null>(null);

  const stock = useMemo(() => stockByProduct(movements.data ?? []), [movements.data]);
  const categoryKey = useMemo(
    () => new Map((categories.data ?? []).map((c) => [c.id, c.key])),
    [categories.data],
  );
  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (products.data ?? [])
      .filter(isLive)
      .filter((p) =>
        filter === "all"
          ? true
          : filter === "inactive"
            ? p.is_active === 0
            : filter === "review"
              ? p.needs_review === 1
              : p.is_active === 1,
      )
      .filter((p) => !needle || productName(p).toLowerCase().includes(needle))
      .sort((a, b) => productName(a).localeCompare(productName(b)));
  }, [products.data, search, filter]);

  const pictures = usePictureUrls(
    membership?.businessId,
    shown.map((p) => p.image_id ?? null),
  );

  const toggle = useSave((p: Product, ctx) => [
    updateOf(ctx, "products", p.id, { is_active: p.is_active === 1 ? 0 : 1 }),
  ]);

  const error = products.error ?? categories.error ?? rules.error ?? movements.error;
  const ready = products.data && categories.data && rules.data;
  const reviewCount = (products.data ?? []).filter((p) => isLive(p) && p.needs_review === 1).length;

  return (
    <>
      <PageHeader
        title="Products"
        subtitle={reviewCount > 0 ? `${reviewCount} still marked "to confirm"` : undefined}
        actions={<Button onClick={() => setEditing("new")}>Add product</Button>}
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <TextInput
          aria-label="Search products"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-xs"
        />
        <Select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="max-w-xs">
          <option value="active">On sale</option>
          <option value="review">To confirm</option>
          <option value="inactive">Switched off</option>
          <option value="all">Everything</option>
        </Select>
      </div>
      {error && <ErrorNote error={error} />}
      {toggle.error && <ErrorNote error={toggle.error} />}
      {!ready && !error && <Loading what="Loading products" />}
      {ready &&
        (shown.length === 0 ? (
          <Empty>No products match.</Empty>
        ) : (
          <Table
            head={[
              { label: "Product" },
              { label: "Category" },
              { label: "Price", numeric: true },
              { label: "Multi-buy" },
              ...(showCosts ? [{ label: "Supplier cost", numeric: true }, { label: "Avg cost", numeric: true }] : []),
              { label: "In stock", numeric: true },
              { label: "" },
            ]}
          >
            {shown.map((p) => {
              const rule = activeRule(rules.data ?? [], p.id);
              const key = p.category_id ? categoryKey.get(p.category_id) : undefined;
              const s = stockFor(stock, p.id);
              return (
                <tr key={p.id} className="hover:bg-surface">
                  <td className={td}>
                    <div className="flex items-center gap-3">
                      <ProductThumb
                        name={p.name}
                        url={p.image_id ? pictures.data?.get(p.image_id) : undefined}
                      />
                      <div>
                        <span className="text-ink">{productName(p)}</span>{" "}
                        {p.needs_review === 1 && <Badge tone="warning">To confirm</Badge>}{" "}
                        {p.is_active === 0 && <Badge>Off</Badge>}
                      </div>
                    </div>
                  </td>
                  <td className={td}>{key && isCategoryKey(key) ? CATEGORY_LABELS[key] : "Other"}</td>
                  <td className={tdNum}>{usd(p.sell_price_usd_cents)}</td>
                  <td className={td}>{rule ? `${rule.buy_qty} for ${usd(rule.bundle_price_usd_cents)}` : "—"}</td>
                  {showCosts && (
                    <>
                      <td className={tdNum}>
                        {p.list_cost_zar_cents === null ? "—" : formatZar(p.list_cost_zar_cents)}
                      </td>
                      <td className={tdNum}>{usd(s.avgCostCents)}</td>
                    </>
                  )}
                  <td className={tdNum}>{s.available}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>
                    <Button kind="quiet" onClick={() => setEditing(p)}>
                      Edit
                    </Button>
                    <Button kind="quiet" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                      {p.is_active === 1 ? "Switch off" : "Switch on"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </Table>
        ))}
      {editing && categories.data && rules.data && (
        <ProductDialog
          product={editing === "new" ? null : editing}
          categoryKey={
            editing === "new" || !editing.category_id ? "other" : (categoryKey.get(editing.category_id) ?? "other")
          }
          rule={editing === "new" ? null : activeRule(rules.data, editing.id)}
          categories={categories.data}
          showCosts={showCosts}
          pictureUrl={
            editing !== "new" && editing.image_id ? pictures.data?.get(editing.image_id) : undefined
          }
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function ProductDialog({
  product,
  categoryKey,
  rule,
  categories,
  showCosts,
  pictureUrl,
  onClose,
}: {
  readonly product: Product | null;
  readonly categoryKey: string;
  readonly rule: PriceRule | null;
  readonly categories: readonly Category[];
  readonly showCosts: boolean;
  readonly pictureUrl: string | undefined;
  readonly onClose: () => void;
}) {
  const money = (c: number | null) => (c === null ? "" : formatCents(c));
  const [form, setForm] = useState<ProductFormInput>({
    name: product?.name ?? "",
    variant: product?.variant ?? "",
    category: isCategoryKey(categoryKey) ? categoryKey : "other",
    sellPrice: money(product?.sell_price_usd_cents ?? null),
    multiBuyQty: rule ? String(rule.buy_qty) : "",
    multiBuyPrice: money(rule?.bundle_price_usd_cents ?? null),
    listCostZar: money(product?.list_cost_zar_cents ?? null),
    packSize: product ? String(product.pack_size) : "1",
    reorderLevel: product?.reorder_level != null ? String(product.reorder_level) : "",
    needsReview: product ? product.needs_review === 1 : false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useSave((parsed: Parameters<typeof productChanges>[4], ctx) =>
    productChanges(ctx, product, rule, categories, parsed),
  );
  const set = (key: keyof ProductFormInput) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = productFormSchema.safeParse(form);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    save.mutate(parsed.data, { onSuccess: onClose });
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={product ? `Edit ${productName(product)}` : "Add product"}
      description="Changing a price never changes past sales: each sale keeps the price it was sold at."
    >
      {product && <PhotoField product={product} url={pictureUrl} />}
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" error={errors.name}>
          <TextInput value={form.name} onChange={set("name")} />
        </Field>
        <Field label="Shade or size" error={errors.variant}>
          <TextInput value={form.variant} onChange={set("variant")} />
        </Field>
        <Field label="Category" error={errors.category}>
          <Select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as CategoryKey }))}>
            {CATEGORY_KEYS.map((k) => (
              <option key={k} value={k}>
                {CATEGORY_LABELS[k]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Sell price (USD)" error={errors.sellPrice}>
          <TextInput inputMode="decimal" value={form.sellPrice} onChange={set("sellPrice")} />
        </Field>
        <Field label="Multi-buy: how many" error={errors.multiBuyQty} hint="Leave both empty for none">
          <TextInput inputMode="numeric" value={form.multiBuyQty} onChange={set("multiBuyQty")} />
        </Field>
        <Field label="Multi-buy: price for them all (USD)" error={errors.multiBuyPrice}>
          <TextInput inputMode="decimal" value={form.multiBuyPrice} onChange={set("multiBuyPrice")} />
        </Field>
        {showCosts && (
          <Field label="Supplier list cost (ZAR)" error={errors.listCostZar}>
            <TextInput inputMode="decimal" value={form.listCostZar} onChange={set("listCostZar")} />
          </Field>
        )}
        <Field label="Pack size" error={errors.packSize}>
          <TextInput inputMode="numeric" value={form.packSize} onChange={set("packSize")} />
        </Field>
        <Field label="Reorder at" error={errors.reorderLevel} hint="Empty uses the shop default">
          <TextInput inputMode="numeric" value={form.reorderLevel} onChange={set("reorderLevel")} />
        </Field>
        <label className="flex min-h-12 items-center gap-3 sm:col-span-2">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={form.needsReview}
            onChange={(e) => setForm((f) => ({ ...f, needsReview: e.target.checked }))}
          />
          <span className="text-sm text-ink">Still to confirm (price or cost not checked yet)</span>
        </label>
        {product?.review_note && form.needsReview && (
          <p className="text-sm text-muted sm:col-span-2">Note: {product.review_note}</p>
        )}
        {save.error && (
          <div className="sm:col-span-2">
            <ErrorNote error={save.error} />
          </div>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button kind="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** The product photo with upload and remove; saved at once, apart from the form. */
function PhotoField({ product, url }: { readonly product: Product; readonly url: string | undefined }) {
  const { membership } = useAuth();
  const client = useQueryClient();
  const canEdit = can(membership?.role, "edit_products");
  const [imageId, setImageId] = useState(product.image_id ?? null);
  const [shownUrl, setShownUrl] = useState(url);
  const [problem, setProblem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const save = useSave((name: string | null, ctx) => [updateOf(ctx, "products", product.id, { image_id: name })]);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !membership) return;
    const why = fileProblem(file);
    setProblem(why);
    if (why) return;
    setUploading(true);
    try {
      const name = await uploadPicture(membership.businessId, file);
      await save.mutateAsync(name);
      setImageId(name);
      setShownUrl(URL.createObjectURL(file));
      await client.invalidateQueries({ queryKey: ["picture-urls"] });
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  async function remove() {
    setProblem(null);
    try {
      await save.mutateAsync(null);
      setImageId(null);
      setShownUrl(undefined);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }

  const busy = uploading || save.isPending;
  return (
    <div className="mb-4 flex items-center gap-4">
      <ProductThumb name={product.name} url={imageId ? shownUrl : undefined} size={80} />
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-raised px-5 text-sm font-semibold text-ink hover:bg-page focus-within:outline focus-within:outline-2 focus-within:outline-primary">
            {uploading ? "Uploading…" : imageId ? "Change photo" : "Add photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              disabled={busy}
              onChange={choose}
            />
          </label>
          {imageId && (
            <Button kind="quiet" disabled={busy} onClick={remove}>
              Remove photo
            </Button>
          )}
        </div>
      )}
      {problem && <p className="text-sm text-danger-fg" role="alert">{problem}</p>}
      {imageId && !shownUrl && !problem && (
        <p className="text-sm text-muted">The photo is still on the phone; it shows here after the phone backs up.</p>
      )}
    </div>
  );
}
