import { type ChangeEvent, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { GARMENT_TRIMS, GARMENT_TYPES, HOOD_STYLES, MoneyError, parseZarToCents } from "@sammys/core";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PriceCell } from "../components/PriceCell";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { deleteOrDeactivate, reactivate } from "../lib/deleteOrDeactivate";

export const Route = createFileRoute("/products_/$productId")({
  component: ProductVariantsPanel,
});

const IMAGE_BUCKET = "product-images";

interface VariantRow {
  id: string;
  sku: string | null;
  size: string | null;
  academic_level: string | null;
  type: string | null;
  colour: string | null;
  fabric: string | null;
  garment_type: string | null;
  hood_style: string | null;
  trim: string | null;
  is_made_to_order: boolean;
  is_stock_tracked: boolean;
  sale_price_cents: number | null;
  hire_price_cents: number | null;
  deposit_cents: number | null;
  replacement_value_cents: number | null;
  reorder_point: number;
  image_path: string | null;
  is_active: boolean;
}

/** Rand-string fields — parsed to cents at submit time via packages/core's parseZarToCents. */
const rand = () =>
  z.string().refine(
    (value) => {
      if (value.trim() === "") return true;
      try {
        parseZarToCents(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Enter a plain rand amount, e.g. 250.00" },
  );

const schema = z.object({
  sku: z.string(),
  size: z.string(),
  academicLevel: z.string(),
  type: z.string(),
  colour: z.string(),
  fabric: z.string(),
  garmentType: z.string(),
  hoodStyle: z.string(),
  trim: z.string(),
  isMadeToOrder: z.boolean(),
  isStockTracked: z.boolean(),
  salePrice: rand(),
  hirePrice: rand(),
  deposit: rand(),
  replacementValue: rand(),
  reorderPoint: z.string().refine((v) => v.trim() === "" || /^\d+$/.test(v), "Whole number only"),
});
type FormValues = z.infer<typeof schema>;

function toCentsOrNull(value: string): number | null {
  return value.trim() === "" ? null : parseZarToCents(value);
}

function fromCents(value: number | null): string {
  return value === null ? "" : (value / 100).toFixed(2);
}

function imageUrl(path: string | null): string | null {
  if (!path) return null;
  return supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
}

function ProductVariantsPanel() {
  const { productId } = Route.useParams();
  const navigate = useNavigate();
  const { storeId } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<VariantRow | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const product = useQuery({
    queryKey: ["products", productId],
    queryFn: async () => {
      const { data, error } = await supabase.from("products").select("id, name").eq("id", productId).single();
      if (error) throw error;
      return data;
    },
  });

  const variants = useQuery({
    queryKey: ["product_variants", productId, showInactive],
    queryFn: async () => {
      let query = supabase
        .from("product_variants")
        .select(
          "id, sku, size, academic_level, colour, fabric, type, garment_type, hood_style, trim, is_made_to_order, is_stock_tracked, sale_price_cents, hire_price_cents, deposit_cents, replacement_value_cents, reorder_point, image_path, is_active",
        )
        .eq("product_id", productId)
        .order("size");
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as VariantRow[];
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: FormValues & { id?: string }) => {
      if (!storeId) throw new Error("No store scope on this session");
      const payload = {
        sku: values.sku.trim() || null,
        size: values.size.trim() || null,
        academic_level: values.academicLevel.trim() || null,
        type: values.type.trim() || null,
        colour: values.colour.trim() || null,
        fabric: values.fabric.trim() || null,
        garment_type: (values.garmentType || null) as never,
        hood_style: (values.hoodStyle || null) as never,
        trim: (values.trim || null) as never,
        is_made_to_order: values.isMadeToOrder,
        // A made-to-order garment has no bin to take stock from, so tracking it
        // would decrement a shelf that was never going to hold it.
        is_stock_tracked: values.isMadeToOrder ? false : values.isStockTracked,
        sale_price_cents: toCentsOrNull(values.salePrice),
        hire_price_cents: toCentsOrNull(values.hirePrice),
        deposit_cents: toCentsOrNull(values.deposit),
        replacement_value_cents: toCentsOrNull(values.replacementValue),
        reorder_point: values.reorderPoint.trim() === "" ? 0 : Number.parseInt(values.reorderPoint, 10),
      };
      if (values.id) {
        const { error } = await supabase.from("product_variants").update(payload).eq("id", values.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("product_variants")
          // Shared across branches — see migration 20260902200000.
          .insert({ ...payload, store_id: null, product_id: productId });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["product_variants", productId] });
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteOrDeactivate("product_variants", id),
    onSuccess: async (outcome) => {
      await queryClient.invalidateQueries({ queryKey: ["product_variants", productId] });
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      setNotice(outcome.deleted ? "Variant deleted." : outcome.reason);
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => reactivate("product_variants", id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["product_variants", productId] });
      await queryClient.invalidateQueries({ queryKey: ["products"] });
    },
  });

  return (
    <div>
      <PageHeader
        title={product.data ? `${product.data.name} — variants` : "Variants"}
        description="A variant is the sellable unit: one size, fabric and cut. Stock is counted per variant."
        actions={
          <Button variant="ghost" onClick={() => void navigate({ to: "/products" })}>
            Back to products
          </Button>
        }
      />
      <div className="mb-md flex items-center justify-between">
        <label className="flex items-center gap-xs text-sm text-muted-foreground">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-primary" />
          Show inactive
        </label>
        <Button onClick={() => setEditing("new")}>Add variant</Button>
      </div>

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {variants.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {variants.isSuccess && variants.data.length === 0 && (
        <EmptyState
          title="No variants yet"
          description="A variant is the actual stock-keeping unit — e.g. Size L. Any physical gown from that bin satisfies an order for it (BRIEF §3.2: no barcodes, no serialised tracking)."
        />
      )}

      {variants.isSuccess && variants.data.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-sm py-sm">Image</th>
                <th className="px-sm py-sm">Size</th>
                <th className="px-sm py-sm">Attributes</th>
                <th className="px-sm py-sm">Sale</th>
                <th className="px-sm py-sm">Hire</th>
                <th className="px-sm py-sm">Deposit</th>
                <th className="px-sm py-sm"></th>
              </tr>
            </thead>
            <tbody>
              {variants.data.map((variant) => (
                <tr
                  key={variant.id}
                  className={`border-t border-border ${!variant.is_active ? "opacity-50" : ""}`}
                >
                  <td className="px-sm py-sm">
                    {imageUrl(variant.image_path) ? (
                      <img
                        src={imageUrl(variant.image_path) ?? undefined}
                        alt=""
                        className="h-10 w-10 rounded-md border border-border object-cover"
                      />
                    ) : (
                      <div className="h-10 w-10 rounded-md border border-dashed border-border" />
                    )}
                  </td>
                  <td className="px-sm py-sm">
                    {variant.size ?? "—"}
                    {!variant.is_active && <span className="ml-sm text-xs text-muted-foreground">(inactive)</span>}
                  </td>
                  <td className="px-sm py-sm">
                    {/* Fabric and cut are not decoration: the same size gown is a
                        different price in cashmere, and staff need to see which
                        one this row is without opening it. */}
                    <span className="flex flex-wrap items-center gap-xs text-xs text-muted-foreground">
                      {[variant.fabric, variant.type, variant.academic_level, variant.colour]
                        .filter((part) => part !== null && part !== "")
                        .join(" · ") || "—"}
                      {variant.garment_type !== null && <Badge variant="outline">{variant.garment_type}</Badge>}
                      {variant.is_made_to_order && <Badge variant="warning">Made to order</Badge>}
                      {!variant.is_stock_tracked && !variant.is_made_to_order && (
                        <Badge variant="secondary">Not stock tracked</Badge>
                      )}
                    </span>
                  </td>
                  <td className="px-sm py-sm">
                    <PriceCell cents={variant.sale_price_cents} fallsBackTo="nothing — no price is set at all" />
                  </td>
                  <td className="px-sm py-sm">
                    <PriceCell cents={variant.hire_price_cents} fallsBackTo="nothing — no price is set at all" />
                  </td>
                  <td className="px-sm py-sm">
                    <PriceCell cents={variant.deposit_cents} fallsBackTo="nothing — no deposit is set at all" />
                  </td>
                  <td className="px-sm py-sm text-right">
                    {variant.is_active ? (
                      <>
                        <Button variant="link" size="sm" onClick={() => setEditing(variant)}>
                          Edit
                        </Button>
                        <Button
                          variant="link"
                          size="sm"
                          className="text-danger-fg"
                          onClick={() => {
                            if (
                              confirm(
                                `Delete "${variant.size ?? "this variant"}"? If it's in use, it will be deactivated instead.`,
                              )
                            ) {
                              deleteMutation.mutate(variant.id);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      </>
                    ) : (
                      <Button variant="link" size="sm" onClick={() => reactivateMutation.mutate(variant.id)}>
                        Reactivate
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <VariantFormModal
          variant={editing === "new" ? null : editing}
          storeId={storeId}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
          onImageChange={() => queryClient.invalidateQueries({ queryKey: ["product_variants", productId] })}
          submitting={upsert.isPending}
          error={
            upsert.isError
              ? upsert.error instanceof MoneyError || upsert.error instanceof Error
                ? upsert.error.message
                : "Save failed"
              : null
          }
        />
      )}
    </div>
  );
}

function VariantFormModal({
  variant,
  storeId,
  onClose,
  onSubmit,
  onImageChange,
  submitting,
  error,
}: {
  readonly variant: VariantRow | null;
  readonly storeId: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (values: FormValues) => void;
  readonly onImageChange: () => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      sku: variant?.sku ?? "",
      size: variant?.size ?? "",
      academicLevel: variant?.academic_level ?? "",
      type: variant?.type ?? "",
      colour: variant?.colour ?? "",
      fabric: variant?.fabric ?? "",
      garmentType: variant?.garment_type ?? "",
      hoodStyle: variant?.hood_style ?? "",
      trim: variant?.trim ?? "",
      isMadeToOrder: variant?.is_made_to_order ?? false,
      isStockTracked: variant?.is_stock_tracked ?? true,
      salePrice: fromCents(variant?.sale_price_cents ?? null),
      hirePrice: fromCents(variant?.hire_price_cents ?? null),
      deposit: fromCents(variant?.deposit_cents ?? null),
      replacementValue: fromCents(variant?.replacement_value_cents ?? null),
      reorderPoint: variant ? String(variant.reorder_point) : "0",
    },
  });

  const madeToOrder = watch("isMadeToOrder");

  const field = (name: keyof FormValues, label: string) => (
    <div>
      <label className="block text-sm font-medium text-foreground" htmlFor={name}>
        {label}
      </label>
      <Input id={name} className="mt-xs" {...register(name)} />
      {errors[name] && <p className="mt-xs text-sm text-danger-fg">{errors[name]?.message}</p>}
    </div>
  );

  /** A select for the columns backed by a Postgres enum, so a free-text typo
   *  cannot reach the database and fail the insert with nothing to explain it. */
  const enumField = (name: keyof FormValues, label: string, values: readonly string[]) => (
    <div>
      <label className="block text-sm font-medium text-foreground" htmlFor={name}>
        {label}
      </label>
      <select
        id={name}
        className="mt-xs h-10 w-full rounded-md border border-border bg-background px-sm text-sm"
        {...register(name)}
      >
        <option value="">Not set</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {value.replace(/_/g, " ")}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <Modal title={variant ? "Edit variant" : "Add variant"} onClose={onClose}>
      {variant && storeId && (
        <VariantImageField variant={variant} storeId={storeId} onChange={onImageChange} />
      )}
      {!variant && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          Save the variant first, then reopen it to add a photo.
        </p>
      )}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid grid-cols-2 gap-md">
        {field("size", "Size")}
        {field("type", "Type")}
        {field("academicLevel", "Academic level")}
        {field("colour", "Colour")}
        {field("fabric", "Fabric")}
        {enumField("garmentType", "Garment type", GARMENT_TYPES)}
        {enumField("hoodStyle", "Hood style", HOOD_STYLES)}
        {enumField("trim", "Trim", GARMENT_TRIMS)}
        {field("sku", "SKU")}
        {field("reorderPoint", "Reorder point")}
        {field("salePrice", "Sale price (R)")}
        {field("hirePrice", "Hire price (R)")}
        {field("deposit", "Deposit (R)")}
        {field("replacementValue", "Replacement value (R)")}

        <label className="col-span-2 flex items-start gap-sm text-sm text-foreground">
          <input type="checkbox" className="mt-xs accent-primary" {...register("isMadeToOrder")} />
          <span>
            Made to order
            <span className="block text-xs text-muted-foreground">
              Made when it is bought, not taken off a shelf. Stock tracking is switched off automatically —
              there is no bin to decrement.
            </span>
          </span>
        </label>

        {!madeToOrder && (
          <label className="col-span-2 flex items-start gap-sm text-sm text-foreground">
            <input type="checkbox" className="mt-xs accent-primary" {...register("isStockTracked")} />
            <span>
              Track stock for this variant
              <span className="block text-xs text-muted-foreground">
                Untick only for something with no physical bin. Untracked variants never appear in a stock count.
              </span>
            </span>
          </label>
        )}

        {error && <p className="col-span-2 text-sm text-danger-fg">{error}</p>}

        <div className="col-span-2 mt-lg flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function VariantImageField({
  variant,
  storeId,
  onChange,
}: {
  readonly variant: VariantRow;
  readonly storeId: string;
  readonly onChange: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [currentPath, setCurrentPath] = useState<string | null>(variant.image_path);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setUploadError(null);
    try {
      const ext = file.name.includes(".") ? file.name.split(".").pop() : "jpg";
      const path = `${storeId}/${variant.id}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadErr } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file);
      if (uploadErr) throw uploadErr;

      const { error: updateErr } = await supabase
        .from("product_variants")
        .update({ image_path: path })
        .eq("id", variant.id);
      if (updateErr) throw updateErr;

      const previousPath = currentPath;
      setCurrentPath(path);
      onChange();
      if (previousPath) {
        await supabase.storage.from(IMAGE_BUCKET).remove([previousPath]);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (!currentPath) return;
    setBusy(true);
    setUploadError(null);
    try {
      const { error: updateErr } = await supabase
        .from("product_variants")
        .update({ image_path: null })
        .eq("id", variant.id);
      if (updateErr) throw updateErr;
      const removedPath = currentPath;
      setCurrentPath(null);
      onChange();
      await supabase.storage.from(IMAGE_BUCKET).remove([removedPath]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Remove failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-lg flex items-center gap-md">
      {imageUrl(currentPath) ? (
        <img
          src={imageUrl(currentPath) ?? undefined}
          alt=""
          className="h-16 w-16 rounded-md border border-border object-cover"
        />
      ) : (
        <div className="flex h-16 w-16 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
          No photo
        </div>
      )}
      <div>
        <label className="inline-block cursor-pointer rounded-md border border-input px-sm py-xs text-sm font-medium text-foreground hover:bg-accent">
          {busy ? "Working..." : currentPath ? "Change photo" : "Upload photo"}
          <input type="file" accept="image/*" className="hidden" disabled={busy} onChange={handleFileChange} />
        </label>
        {currentPath && (
          <Button variant="link" size="sm" className="ml-sm text-danger-fg" disabled={busy} onClick={handleRemove}>
            Remove
          </Button>
        )}
        {uploadError && <p className="mt-xs text-sm text-danger-fg">{uploadError}</p>}
      </div>
    </div>
  );
}
