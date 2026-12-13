import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { deleteOrDeactivate, reactivate } from "../lib/deleteOrDeactivate";

export const Route = createFileRoute("/categories")({
  component: CategoriesPage,
});

interface CategoryRow {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  is_active: boolean;
}

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
});
type FormValues = z.infer<typeof schema>;

function CategoriesPage() {
  const { storeId } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<CategoryRow | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const categories = useQuery({
    queryKey: ["categories", showInactive],
    queryFn: async () => {
      let query = supabase
        .from("categories")
        .select("id, name, parent_id, sort_order, is_active")
        .order("sort_order")
        .order("name");
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as CategoryRow[];
    },
  });

  /**
   * How many exist at all, ignoring the active filter.
   *
   * Without this an all-inactive catalogue renders as "No categories yet",
   * which is a different problem with a different fix and sends whoever reads
   * it looking in the wrong place entirely.
   */
  const totalCount = useQuery({
    queryKey: ["categories", "total-count"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("categories")
        .select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: { id?: string; name: string }) => {
      if (!storeId) throw new Error("No store scope on this session");
      if (values.id) {
        const { error } = await supabase
          .from("categories")
          .update({ name: values.name })
          .eq("id", values.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("categories").insert({
          // Null means every branch — the catalogue is shared (migration
          // 20260902200000). Both shops sell the same gowns; stock is what
          // differs, not the product list.
          store_id: null,
          name: values.name,
        });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteOrDeactivate("categories", id),
    onSuccess: async (outcome) => {
      await queryClient.invalidateQueries({ queryKey: ["categories"] });
      setNotice(outcome.deleted ? "Category deleted." : outcome.reason);
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => reactivate("categories", id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["categories"] }),
  });

  return (
    <div>
      <PageHeader
        title="Categories"
        description="Group products for the sell-screen tabs and admin filters."
        actions={
          <>
            <label className="flex items-center gap-xs text-sm text-muted-foreground">
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-primary" />
              Show inactive
            </label>
            <Button onClick={() => setEditing("new")}>Add category</Button>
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

      {categories.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {categories.isError && (
        <p className="text-sm text-danger-fg">
          {categories.error instanceof Error ? categories.error.message : "Failed to load categories"}
        </p>
      )}

      {categories.isSuccess && categories.data.length === 0 && (totalCount.data ?? 0) > 0 && !showInactive && (
        <EmptyState
          title={`All ${totalCount.data} categories are inactive`}
          description="Nothing has been deleted — they are just switched off, so cashiers do not see them on the sell screen. Show them to check, then reactivate the ones you still use."
          action={<Button onClick={() => setShowInactive(true)}>Show inactive</Button>}
        />
      )}

      {categories.isSuccess && categories.data.length === 0 && ((totalCount.data ?? 0) === 0 || showInactive) && (
        <EmptyState
          title="No categories yet"
          description="Categories group the catalogue into the tabs cashiers see on the sell screen — e.g. Diploma Gowns, Degree Gowns, Belt/Sash. Add the first one, or use CSV Import to bring in the full catalogue at once."
          action={<Button onClick={() => setEditing("new")}>Add category</Button>}
        />
      )}

      {categories.isSuccess && categories.data.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Name</th>
                <th className="px-md py-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {categories.data.map((category) => (
                <tr key={category.id} className={`border-t border-border ${!category.is_active ? "opacity-50" : ""}`}>
                  <td className="px-md py-sm text-foreground">
                    {category.name}
                    {!category.is_active && <span className="ml-sm text-xs text-muted-foreground">(inactive)</span>}
                  </td>
                  <td className="px-md py-sm text-right">
                    {category.is_active ? (
                      <>
                        <Button variant="link" size="sm" onClick={() => setEditing(category)}>
                          Edit
                        </Button>
                        <Button
                          variant="link"
                          size="sm"
                          className="text-danger-fg"
                          onClick={() => {
                            if (confirm(`Delete "${category.name}"? If it's in use, it will be deactivated instead.`)) {
                              deleteMutation.mutate(category.id);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      </>
                    ) : (
                      <Button variant="link" size="sm" onClick={() => reactivateMutation.mutate(category.id)}>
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

      {editing && (
        <CategoryFormModal
          category={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={(values) =>
            upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })
          }
          submitting={upsert.isPending}
          error={upsert.isError ? (upsert.error instanceof Error ? upsert.error.message : "Save failed") : null}
        />
      )}
    </div>
  );
}

function CategoryFormModal({
  category,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly category: CategoryRow | null;
  readonly onClose: () => void;
  readonly onSubmit: (values: FormValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: category?.name ?? "" },
  });

  return (
    <Modal title={category ? "Edit category" : "Add category"} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <label className="block text-sm font-medium text-foreground" htmlFor="name">
          Name
        </label>
        <Input id="name" autoFocus className="mt-xs" {...register("name")} />
        {errors.name && <p className="mt-xs text-sm text-danger-fg">{errors.name.message}</p>}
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
