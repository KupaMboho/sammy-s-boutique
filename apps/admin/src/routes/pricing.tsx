import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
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
import { Badge } from "@/components/ui/badge";
import { useActiveStoreId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

interface PriceListRow {
  id: string;
  name: string;
  store_id: string | null;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
  price_list_items: { count: number }[];
}

interface ScopeRow {
  price_list_id: string;
  scope_type: "global" | "institution_group" | "institution";
  scope_id: string | null;
}

interface Option {
  id: string;
  label: string;
}

const schema = z
  .object({
    name: z.string().trim().min(1, "Give the list a name"),
    scopeType: z.enum(["global", "institution_group", "institution"]),
    scopeValue: z.string(),
    sharedAcrossBranches: z.boolean(),
    effectiveFrom: z.string().min(1, "A start date is required"),
    effectiveTo: z.string(),
  })
  .refine((v) => v.effectiveTo === "" || v.effectiveTo >= v.effectiveFrom, {
    path: ["effectiveTo"],
    message: "The end date cannot be before the start date",
  })
  .refine((v) => v.scopeType === "global" || v.scopeValue !== "", {
    path: ["scopeValue"],
    message: "Choose which group or institution this applies to",
  });
type FormValues = z.infer<typeof schema>;

function todayIso(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

function periodLabel(row: PriceListRow): string {
  return row.effective_to ? `${row.effective_from.slice(0, 10)} → ${row.effective_to.slice(0, 10)}` : `from ${row.effective_from.slice(0, 10)}`;
}

/**
 * Price lists — how something is charged at other than the variant's own price
 * (ADR-016, extended by ADR-020).
 *
 * Two dimensions, and they are independent, which is why the form asks them
 * separately:
 *
 *  - *Who* it applies to: everyone, a group of institutions that share a
 *    negotiated rate, or one institution. More specific always beats less
 *    specific, whatever the dates say.
 *  - *Where* it applies: every branch (the normal case now that prices are
 *    shared) or only the branch selected in the top bar.
 */
function PricingPage() {
  const storeId = useActiveStoreId();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<PriceListRow | "new" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const lists = useQuery({
    queryKey: ["price_lists"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("price_lists")
        .select("id, name, store_id, effective_from, effective_to, is_active, price_list_items(count)")
        .order("effective_from", { ascending: false });
      if (error) throw error;
      return data as unknown as PriceListRow[];
    },
  });

  const scopes = useQuery({
    queryKey: ["price_list_scopes"],
    queryFn: async () => {
      const { data, error } = await supabase.from("price_list_scopes").select("price_list_id, scope_type, scope_id");
      if (error) throw error;
      return data as ScopeRow[];
    },
  });

  const groups = useQuery({
    queryKey: ["institution-price-groups", "options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_price_groups")
        .select("id, code, name")
        .eq("is_active", true)
        .order("code");
      if (error) throw error;
      return data.map((row): Option => ({ id: row.id, label: `${row.code} — ${row.name}` }));
    },
  });

  const institutions = useQuery({
    queryKey: ["institutions", "options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institutions")
        .select("id, name, short_name")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data.map((row): Option => ({ id: row.id, label: row.short_name ? `${row.name} (${row.short_name})` : row.name }));
    },
  });

  const scopeByList = useMemo(() => new Map((scopes.data ?? []).map((row) => [row.price_list_id, row])), [scopes.data]);
  const optionLabel = useMemo(() => {
    const map = new Map<string, string>();
    for (const option of [...(groups.data ?? []), ...(institutions.data ?? [])]) map.set(option.id, option.label);
    return map;
  }, [groups.data, institutions.data]);

  const upsert = useMutation({
    mutationFn: async (values: FormValues & { id?: string }) => {
      if (!storeId) throw new Error("No branch scope on this session");
      const payload = {
        // Null means every branch, present and future. That is now the default,
        // because the same figures maintained per branch drift apart the first
        // time someone updates one and not the other.
        store_id: values.sharedAcrossBranches ? null : storeId,
        name: values.name.trim(),
        effective_from: values.effectiveFrom,
        effective_to: values.effectiveTo === "" ? null : values.effectiveTo,
      };

      const listId = values.id ?? null;
      let savedId = listId;
      if (listId === null) {
        const { data, error } = await supabase.from("price_lists").insert(payload).select("id").single();
        if (error) throw error;
        savedId = data.id;
      } else {
        const { error } = await supabase.from("price_lists").update(payload).eq("id", listId);
        if (error) throw error;
      }
      if (savedId === null) throw new Error("The price list was not saved");

      // One scope per list from this screen, updated in place rather than
      // deleted and re-inserted.
      //
      // That distinction matters off this screen: the tablet's pull carries no
      // tombstones, so a deleted scope stays on every device forever. A list
      // whose scope moved from Group A to Group B would then match both, and
      // the more specific of two wrong answers wins. Updating a stable row
      // propagates the change instead of stacking a second one on top of it.
      const { data: existingScope, error: readScopeError } = await supabase
        .from("price_list_scopes")
        .select("id")
        .eq("price_list_id", savedId)
        .maybeSingle();
      if (readScopeError) throw readScopeError;

      const scopePayload = {
        price_list_id: savedId,
        scope_type: values.scopeType,
        scope_id: values.scopeType === "global" ? null : values.scopeValue,
      };
      const { error: scopeError } = existingScope
        ? await supabase.from("price_list_scopes").update(scopePayload).eq("id", existingScope.id)
        : await supabase.from("price_list_scopes").insert(scopePayload);
      if (scopeError) throw scopeError;
    },
    onSuccess: async (_data, values) => {
      setEditing(null);
      setNotice(
        values.sharedAcrossBranches
          ? "Price list saved. It applies at every branch from its start date."
          : "Price list saved. It applies at this branch only, from its start date.",
      );
      await queryClient.invalidateQueries({ queryKey: ["price_lists"] });
      await queryClient.invalidateQueries({ queryKey: ["price_list_scopes"] });
    },
    onError: (error) => setNotice(errorMessage(error, "Could not save the price list")),
  });

  const setActive = useMutation({
    mutationFn: async ({ id, isActive }: { id: string; isActive: boolean }) => {
      const { error } = await supabase.from("price_lists").update({ is_active: isActive }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["price_lists"] });
    },
    onError: (error) => setNotice(errorMessage(error, "Could not change the price list")),
  });

  const rows = lists.data ?? [];

  return (
    <div>
      <PageHeader
        title="Pricing"
        description="A variant is charged at its own price unless a price list says otherwise. A list aimed at one institution beats one aimed at a group it belongs to, which beats a general list — whatever the dates say."
        actions={<Button onClick={() => setEditing("new")}>New price list</Button>}
      />

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}
      {lists.isError && (
        <p className="mb-md text-sm text-danger-fg">{errorMessage(lists.error, "Could not load price lists")}</p>
      )}

      {lists.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {lists.isSuccess && rows.length === 0 && (
        <EmptyState
          title="No price lists"
          description="Every variant is charged at its own price. Add a list to override that — for a season, for a group of institutions, or for one."
        />
      )}

      {rows.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Name</th>
                <th className="px-md py-sm">Applies to</th>
                <th className="px-md py-sm">Branches</th>
                <th className="px-md py-sm">Period</th>
                <th className="px-md py-sm text-right">Items priced</th>
                <th className="px-md py-sm">Status</th>
                <th className="px-md py-sm" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const started = row.effective_from.slice(0, 10) <= todayIso();
                const ended = row.effective_to !== null && row.effective_to.slice(0, 10) < todayIso();
                const scope = scopeByList.get(row.id);
                return (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-md py-sm">
                      <Link
                        to="/pricing/$priceListId"
                        params={{ priceListId: row.id }}
                        className="font-medium text-primary hover:underline"
                      >
                        {row.name}
                      </Link>
                    </td>
                    <td className="px-md py-sm text-muted-foreground">
                      {scope === undefined || scope.scope_type === "global" ? (
                        "Everyone"
                      ) : (
                        <span className="flex items-center gap-xs">
                          <Badge variant="outline">{scope.scope_type === "institution_group" ? "Group" : "One"}</Badge>
                          {scope.scope_id === null ? "—" : (optionLabel.get(scope.scope_id) ?? "unknown")}
                        </span>
                      )}
                    </td>
                    <td className="px-md py-sm text-muted-foreground">
                      {row.store_id === null ? "All branches" : "This branch"}
                    </td>
                    <td className="whitespace-nowrap px-md py-sm text-muted-foreground">{periodLabel(row)}</td>
                    <td className="px-md py-sm text-right tabular-nums">{row.price_list_items[0]?.count ?? 0}</td>
                    <td className="px-md py-sm">
                      {/* Inactive is a decision; not-yet-started and expired are
                          facts about the date. Showing them apart stops someone
                          "fixing" a list that is simply out of season. */}
                      {!row.is_active ? (
                        <Badge variant="outline">Inactive</Badge>
                      ) : ended ? (
                        <Badge variant="outline">Expired</Badge>
                      ) : !started ? (
                        <Badge variant="warning">Not started</Badge>
                      ) : (
                        <Badge variant="success">Live</Badge>
                      )}
                    </td>
                    <td className="px-md py-sm">
                      <div className="flex justify-end gap-sm">
                        <Button variant="outline" size="sm" onClick={() => setEditing(row)}>
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setActive.mutate({ id: row.id, isActive: !row.is_active })}
                        >
                          {row.is_active ? "Deactivate" : "Reactivate"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {editing && (
        <PriceListFormModal
          list={editing === "new" ? null : editing}
          scope={editing === "new" ? undefined : scopeByList.get(editing.id)}
          groups={groups.data ?? []}
          institutions={institutions.data ?? []}
          submitting={upsert.isPending}
          error={upsert.isError ? errorMessage(upsert.error, "Could not save") : null}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
        />
      )}

    </div>
  );
}

function PriceListFormModal({
  list,
  scope,
  groups,
  institutions,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  readonly list: PriceListRow | null;
  readonly scope: ScopeRow | undefined;
  readonly groups: readonly Option[];
  readonly institutions: readonly Option[];
  readonly submitting: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (values: FormValues) => void;
}) {
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: list?.name ?? "",
      scopeType: scope?.scope_type ?? "global",
      scopeValue: scope?.scope_id ?? "",
      // Shared is the default for a new list — see ADR-020.
      sharedAcrossBranches: list === null ? true : list.store_id === null,
      effectiveFrom: list?.effective_from?.slice(0, 10) ?? todayIso(),
      effectiveTo: list?.effective_to?.slice(0, 10) ?? "",
    },
  });

  const scopeType = watch("scopeType");
  const scopeValue = watch("scopeValue");
  const options = scopeType === "institution_group" ? groups : institutions;

  return (
    <Modal title={list ? "Edit price list" : "New price list"} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="name">
            Name
          </label>
          <Input id="name" className="mt-xs" placeholder="Group A 2027" {...register("name")} />
          {errors.name && <p className="mt-xs text-sm text-danger-fg">{errors.name.message}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="scopeType">
            Applies to
          </label>
          <select
            id="scopeType"
            className="mt-xs h-10 w-full rounded-md border border-border bg-background px-sm text-sm"
            {...register("scopeType")}
            onChange={(event) => {
              setValue("scopeType", event.target.value as FormValues["scopeType"]);
              setValue("scopeValue", "");
            }}
          >
            <option value="global">Everyone</option>
            <option value="institution_group">A price group</option>
            <option value="institution">One institution</option>
          </select>
          <p className="mt-xs text-xs text-muted-foreground">
            More specific wins: one institution beats a group it belongs to, which beats everyone — regardless
            of which list was published more recently.
          </p>
        </div>

        {scopeType !== "global" && (
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="scopeValue">
              {scopeType === "institution_group" ? "Which group" : "Which institution"}
            </label>
            <select
              id="scopeValue"
              className="mt-xs h-10 w-full rounded-md border border-border bg-background px-sm text-sm"
              value={scopeValue}
              onChange={(event) => setValue("scopeValue", event.target.value)}
            >
              <option value="">Choose one</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            {errors.scopeValue && <p className="mt-xs text-sm text-danger-fg">{errors.scopeValue.message}</p>}
            {scopeType === "institution_group" && options.length === 0 && (
              <p className="mt-xs text-xs text-muted-foreground">
                No price groups exist yet — create one under Price groups first.
              </p>
            )}
          </div>
        )}

        <label className="flex items-start gap-sm text-sm text-foreground">
          <input type="checkbox" className="mt-xs accent-primary" {...register("sharedAcrossBranches")} />
          <span>
            Use these prices at every branch
            <span className="block text-xs text-muted-foreground">
              Including branches that do not exist yet. Untick to price this branch differently from the rest —
              which then has to be maintained separately.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="from">
              Effective from
            </label>
            <Input id="from" type="date" className="mt-xs" {...register("effectiveFrom")} />
            {errors.effectiveFrom && <p className="mt-xs text-sm text-danger-fg">{errors.effectiveFrom.message}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="to">
              Effective to
            </label>
            <Input id="to" type="date" className="mt-xs" {...register("effectiveTo")} />
            <p className="mt-xs text-xs text-muted-foreground">Blank for no end. The last day counts.</p>
            {errors.effectiveTo && <p className="mt-xs text-sm text-danger-fg">{errors.effectiveTo.message}</p>}
          </div>
        </div>

        {error && <p className="text-sm text-danger-fg">{error}</p>}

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
