import { useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { deleteOrDeactivate, reactivate } from "../lib/deleteOrDeactivate";

export const Route = createFileRoute("/products")({
  component: ProductsPage,
});

interface ProductRow {
  id: string;
  name: string;
  category_id: string | null;
  is_sellable: boolean;
  is_hireable: boolean;
  is_active: boolean;
  categories: { name: string } | null;
  product_variants: { count: number }[];
}

interface CategoryOption {
  id: string;
  name: string;
}

const schema = z
  .object({
    name: z.string().trim().min(1, "Name is required"),
    categoryId: z.string().min(1, "Choose a category"),
    isSellable: z.boolean(),
    isHireable: z.boolean(),
  })
  .refine((values) => values.isSellable || values.isHireable, {
    message: "A product must be sellable, hireable, or both",
    path: ["isHireable"],
  });
type FormValues = z.infer<typeof schema>;

function ProductsPage() {
  const { storeId } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<ProductRow | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const products = useQuery({
    queryKey: ["products", showInactive],
    queryFn: async () => {
      let query = supabase
        .from("products")
        .select("id, name, category_id, is_sellable, is_hireable, is_active, categories(name), product_variants(count)")
        .order("sort_order")
        .order("name");
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as ProductRow[];
    },
  });

  /**
   * What exists regardless of the active filter.
   *
   * An all-inactive catalogue rendered as "No products yet" and "Add a category
   * first" — both of which describe an empty system and send whoever reads them
   * to build one that is already there.
   */
  const totals = useQuery({
    queryKey: ["catalogue", "total-counts"],
    queryFn: async () => {
      const [products, categories] = await Promise.all([
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("categories").select("id", { count: "exact", head: true }),
      ]);
      if (products.error) throw products.error;
      if (categories.error) throw categories.error;
      return { products: products.count ?? 0, categories: categories.count ?? 0 };
    },
  });

  const categories = useQuery({
    queryKey: ["categories", "options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("categories")
        .select("id, name")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data as CategoryOption[];
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: FormValues & { id?: string }) => {
      if (!storeId) throw new Error("No store scope on this session");
      const payload = {
        name: values.name,
        category_id: values.categoryId,
        is_sellable: values.isSellable,
        is_hireable: values.isHireable,
      };
      if (values.id) {
        const { error } = await supabase.from("products").update(payload).eq("id", values.id);
        if (error) throw error;
      } else {
        // Shared across branches — see migration 20260902200000.
        const { error } = await supabase.from("products").insert({ ...payload, store_id: null });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteOrDeactivate("products", id),
    onSuccess: async (outcome) => {
      await queryClient.invalidateQueries({ queryKey: ["products"] });
      setNotice(outcome.deleted ? "Product deleted." : outcome.reason);
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => reactivate("products", id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["products"] }),
  });

  return (
    <div>
      <PageHeader
        title="Products"
        description="Everything can be both sold and hired by default (B4) — restrict a product if it isn't."
        actions={
          <>
            <label className="flex items-center gap-xs text-sm text-muted-foreground">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-primary" />
              Show inactive
            </label>
            <Button onClick={() => setEditing("new")} disabled={categories.isSuccess && categories.data.length === 0}>
              Add product
            </Button>
          </>
        }
      />

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {categories.isSuccess && categories.data.length === 0 && (
        <p className="mb-md rounded-md bg-warning-bg px-sm py-sm text-sm text-warning-fg">
          {(totals.data?.categories ?? 0) > 0
            ? `All ${totals.data?.categories} categories are switched off, so there is none to group a product under. Reactivate one on the Categories page.`
            : "Add a category first — products need one to group under on the sell screen."}
        </p>
      )}

      {products.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {products.isError && (
        <p className="text-sm text-danger-fg">
          {products.error instanceof Error ? products.error.message : "Failed to load products"}
        </p>
      )}

      {products.isSuccess && products.data.length === 0 && (totals.data?.products ?? 0) > 0 && !showInactive && (
        <EmptyState
          title={`All ${totals.data?.products} products are inactive`}
          description="Nothing has been deleted — they are switched off, so cashiers do not see them on the sell screen. Show them to check, then reactivate the ones you still sell."
          action={<Button onClick={() => setShowInactive(true)}>Show inactive</Button>}
        />
      )}

      {products.isSuccess && products.data.length === 0 && ((totals.data?.products ?? 0) === 0 || showInactive) && (
        <EmptyState
          title="No products yet"
          description="A product is the thing itself — 'Bachelor Gown', 'Mortar Board'. Variants (size, colour, price) live underneath it. Gowns have no barcodes (BRIEF §3.2) — stock is tracked by variant quantity, not by scanning individual items."
          action={<Button onClick={() => setEditing("new")}>Add product</Button>}
        />
      )}

      {products.isSuccess && products.data.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Name</th>
                <th className="px-md py-sm">Category</th>
                <th className="px-md py-sm">Sale / Hire</th>
                <th className="px-md py-sm">Variants</th>
                <th className="px-md py-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.data.map((product) => (
                <tr key={product.id} className={`border-t border-border hover:bg-muted/50 ${!product.is_active ? "opacity-50" : ""}`}>
                  <td className="px-md py-sm">
                    {product.is_active ? (
                      <Link
                        to="/products/$productId"
                        params={{ productId: product.id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {product.name}
                      </Link>
                    ) : (
                      <span className="font-medium text-muted-foreground">{product.name}</span>
                    )}
                    {!product.is_active && <span className="ml-sm text-xs text-muted-foreground">(inactive)</span>}
                  </td>
                  <td className="px-md py-sm text-muted-foreground">{product.categories?.name ?? "—"}</td>
                  <td className="px-md py-sm text-muted-foreground">
                    {[product.is_sellable && "Sale", product.is_hireable && "Hire"].filter(Boolean).join(" / ")}
                  </td>
                  <td className="px-md py-sm text-muted-foreground">{product.product_variants[0]?.count ?? 0}</td>
                  <td className="px-md py-sm text-right">
                    {product.is_active ? (
                      <>
                        <Button variant="link" size="sm" onClick={() => setEditing(product)}>
                          Edit
                        </Button>
                        <Button
                          variant="link"
                          size="sm"
                          className="text-danger-fg"
                          onClick={() => {
                            if (confirm(`Delete "${product.name}"? If it's in use, it will be deactivated instead.`)) {
                              deleteMutation.mutate(product.id);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      </>
                    ) : (
                      <Button variant="link" size="sm" onClick={() => reactivateMutation.mutate(product.id)}>
                        Reactivate
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {editing && categories.isSuccess && (
        <ProductFormModal
          product={editing === "new" ? null : editing}
          categories={categories.data}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
          submitting={upsert.isPending}
          error={upsert.isError ? (upsert.error instanceof Error ? upsert.error.message : "Save failed") : null}
        />
      )}

    </div>
  );
}

function ProductFormModal({
  product,
  categories,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly product: ProductRow | null;
  readonly categories: readonly CategoryOption[];
  readonly onClose: () => void;
  readonly onSubmit: (values: FormValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: product?.name ?? "",
      categoryId: product?.category_id ?? "",
      isSellable: product?.is_sellable ?? true,
      isHireable: product?.is_hireable ?? true,
    },
  });

  return (
    <Modal title={product ? "Edit product" : "Add product"} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <label className="block text-sm font-medium text-foreground" htmlFor="name">
          Name
        </label>
        <Input id="name" autoFocus className="mt-xs" {...register("name")} />
        {errors.name && <p className="mt-xs text-sm text-danger-fg">{errors.name.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="categoryId">
          Category
        </label>
        <Controller
          name="categoryId"
          control={control}
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="categoryId" className="mt-xs">
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        {errors.categoryId && <p className="mt-xs text-sm text-danger-fg">{errors.categoryId.message}</p>}

        <div className="mt-md flex gap-lg">
          <label className="flex items-center gap-xs text-sm text-foreground">
            <input type="checkbox" {...register("isSellable")} className="accent-primary" /> Sellable
          </label>
          <label className="flex items-center gap-xs text-sm text-foreground">
            <input type="checkbox" {...register("isHireable")} className="accent-primary" /> Hireable
          </label>
        </div>
        {errors.isHireable && <p className="mt-xs text-sm text-danger-fg">{errors.isHireable.message}</p>}
        {error && <p className="mt-md text-sm text-danger-fg">{error}</p>}

        <div className="mt-lg flex justify-end gap-sm">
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
