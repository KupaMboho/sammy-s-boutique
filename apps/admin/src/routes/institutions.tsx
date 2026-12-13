import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { INSTITUTION_TYPES, asInstitutionType } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "../lib/supabase";
import { errorMessage } from "../lib/errorMessage";

export const Route = createFileRoute("/institutions")({
  component: InstitutionsPage,
});

interface InstitutionRow {
  id: string;
  name: string;
  short_name: string | null;
  type: string | null;
  price_group_id: string | null;
  is_custom: boolean;
  is_active: boolean;
  notes: string | null;
}

interface GroupRow {
  id: string;
  code: string;
  name: string;
}

/** Reads better than the enum value, without changing what is stored. */
const TYPE_LABELS: Record<string, string> = {
  traditional_university: "Traditional university",
  university_of_technology: "University of technology",
  comprehensive_university: "Comprehensive university",
  private_college: "Private college",
  tvet: "TVET college",
  school: "School",
  preschool: "Pre-school",
  church: "Church",
  other: "Other",
};

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  shortName: z.string().trim(),
  type: z.string(),
  priceGroupId: z.string(),
  isActive: z.boolean(),
  notes: z.string().trim(),
});
type FormValues = z.infer<typeof schema>;

function InstitutionsPage() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<InstitutionRow | "new" | null>(null);
  const [merging, setMerging] = useState<InstitutionRow | null>(null);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  const institutions = useQuery({
    queryKey: ["institutions", "admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institutions")
        .select("id, name, short_name, type, price_group_id, is_custom, is_active, notes")
        .order("name");
      if (error) throw error;
      return data as InstitutionRow[];
    },
  });

  const groups = useQuery({
    queryKey: ["institution-price-groups"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_price_groups")
        .select("id, code, name")
        .order("code");
      if (error) throw error;
      return data as GroupRow[];
    },
  });

  /** Faculty counts, so the table can show which institutions still have none. */
  const facultyCounts = useQuery({
    queryKey: ["faculty-counts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("faculties").select("institution_id");
      if (error) throw error;
      const counts = new Map<string, number>();
      for (const row of data as { institution_id: string }[]) {
        counts.set(row.institution_id, (counts.get(row.institution_id) ?? 0) + 1);
      }
      return counts;
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: FormValues & { id?: string }) => {
      const payload = {
        name: values.name,
        short_name: values.shortName === "" ? null : values.shortName,
        // The select gives a plain string; the column is an enum. Narrowing
        // here means an unrecognised value becomes null rather than a failed
        // insert the form cannot explain.
        type: asInstitutionType(values.type),
        price_group_id: values.priceGroupId === "" ? null : values.priceGroupId,
        is_active: values.isActive,
        notes: values.notes === "" ? null : values.notes,
        // Editing a POS-created record in the portal is the review step, so it
        // stops being flagged as needing one.
        is_custom: false,
      };
      const { error } = values.id
        ? await supabase.from("institutions").update(payload).eq("id", values.id)
        : await supabase.from("institutions").insert(payload);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["institutions"] });
      setEditing(null);
    },
  });

  const groupsById = useMemo(
    () => new Map((groups.data ?? []).map((group) => [group.id, group])),
    [groups.data],
  );

  const visible = useMemo(() => {
    const rows = institutions.data ?? [];
    const term = search.trim().toLowerCase();
    if (term === "") return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(term) ||
        (row.short_name ?? "").toLowerCase().includes(term),
    );
  }, [institutions.data, search]);

  const needingReview = (institutions.data ?? []).filter((row) => row.is_custom);

  return (
    <div>
      <PageHeader
        title="Institutions"
        description="Universities, colleges, schools and churches. Shared by every branch — an institution is not a per-shop record."
        actions={<Button onClick={() => setEditing("new")}>Add institution</Button>}
      />

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {needingReview.length > 0 && (
        <p className="mb-md rounded-md bg-warning-bg px-sm py-sm text-sm text-warning-fg">
          {needingReview.length} institution{needingReview.length === 1 ? " was" : "s were"} created at the
          till from the &quot;Other&quot; box and {needingReview.length === 1 ? "has" : "have"} not been
          reviewed. Check for duplicates of ones already listed, then edit or merge.
        </p>
      )}

      <div className="mb-md">
        <Input
          placeholder="Search by name or short name"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="max-w-sm"
        />
      </div>

      {institutions.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {institutions.isError && (
        <p className="text-sm text-danger-fg">{errorMessage(institutions.error, "Failed to load institutions")}</p>
      )}

      {institutions.isSuccess && institutions.data.length === 0 && (
        <EmptyState
          title="No institutions yet"
          description="An institution is where a graduate studied. It drives which price list applies and which faculty colours staff can pick from at the till."
          action={<Button onClick={() => setEditing("new")}>Add the first one</Button>}
        />
      )}

      {institutions.isSuccess && institutions.data.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Name</th>
                <th className="px-md py-sm">Short name</th>
                <th className="px-md py-sm">Type</th>
                <th className="px-md py-sm">Price group</th>
                <th className="px-md py-sm text-right">Faculties</th>
                <th className="px-md py-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => {
                const group = row.price_group_id === null ? null : groupsById.get(row.price_group_id);
                const faculties = facultyCounts.data?.get(row.id) ?? 0;
                return (
                  <tr key={row.id} className={`border-t border-border ${row.is_active ? "" : "opacity-50"}`}>
                    <td className="px-md py-sm text-foreground">
                      <Link to="/institutions/$institutionId" params={{ institutionId: row.id }} className="hover:underline">
                        {row.name}
                      </Link>
                      {row.is_custom && (
                        <Badge variant="secondary" className="ml-sm">
                          Added at the till
                        </Badge>
                      )}
                      {!row.is_active && <span className="ml-sm text-xs text-muted-foreground">(inactive)</span>}
                    </td>
                    <td className="px-md py-sm text-muted-foreground">{row.short_name ?? "—"}</td>
                    <td className="px-md py-sm text-muted-foreground">
                      {row.type === null ? "—" : (TYPE_LABELS[row.type] ?? row.type)}
                    </td>
                    <td className="px-md py-sm">
                      {group === undefined || group === null ? (
                        <span
                          className="text-muted-foreground"
                          title="Priced on its own — no group rate applies"
                        >
                          —
                        </span>
                      ) : (
                        <Badge variant="outline">{group.code}</Badge>
                      )}
                    </td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">
                      {faculties === 0 ? (
                        <span title="No faculty colours captured — staff will have to enter a colour by hand">0</span>
                      ) : (
                        faculties
                      )}
                    </td>
                    <td className="px-md py-sm text-right">
                      <Button variant="link" size="sm" onClick={() => setEditing(row)}>
                        Edit
                      </Button>
                      <Button variant="link" size="sm" onClick={() => setMerging(row)}>
                        Merge
                      </Button>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-md py-lg text-center text-sm text-muted-foreground">
                    Nothing matches &quot;{search}&quot;.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}

      {editing && (
        <InstitutionFormModal
          institution={editing === "new" ? null : editing}
          groups={groups.data ?? []}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
          submitting={upsert.isPending}
          error={upsert.isError ? errorMessage(upsert.error, "Save failed") : null}
        />
      )}

      {merging && (
        <MergeModal
          source={merging}
          candidates={(institutions.data ?? []).filter((row) => row.id !== merging.id)}
          onClose={() => setMerging(null)}
          onDone={async (message) => {
            setMerging(null);
            setNotice(message);
            await queryClient.invalidateQueries({ queryKey: ["institutions"] });
            await queryClient.invalidateQueries({ queryKey: ["faculty-counts"] });
          }}
        />
      )}
    </div>
  );
}

function InstitutionFormModal({
  institution,
  groups,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly institution: InstitutionRow | null;
  readonly groups: readonly GroupRow[];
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
    defaultValues: {
      name: institution?.name ?? "",
      shortName: institution?.short_name ?? "",
      type: institution?.type ?? "",
      priceGroupId: institution?.price_group_id ?? "",
      isActive: institution?.is_active ?? true,
      notes: institution?.notes ?? "",
    },
  });

  return (
    <Modal title={institution ? "Edit institution" : "Add institution"} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="name">
            Name
          </label>
          <Input id="name" autoFocus className="mt-xs" {...register("name")} />
          {errors.name && <p className="mt-xs text-sm text-danger-fg">{errors.name.message}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="shortName">
            Short name
          </label>
          <Input id="shortName" className="mt-xs" placeholder="WITS" {...register("shortName")} />
          <p className="mt-xs text-xs text-muted-foreground">
            Used in the CSV files to refer to this institution. Must be unique.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="type">
            Type
          </label>
          <select
            id="type"
            className="mt-xs h-10 w-full rounded-md border border-border bg-background px-sm text-sm"
            {...register("type")}
          >
            <option value="">Not set</option>
            {INSTITUTION_TYPES.map((value) => (
              <option key={value} value={value}>
                {TYPE_LABELS[value] ?? value}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="priceGroupId">
            Price group
          </label>
          <select
            id="priceGroupId"
            className="mt-xs h-10 w-full rounded-md border border-border bg-background px-sm text-sm"
            {...register("priceGroupId")}
          >
            <option value="">No group — priced on its own</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.code} — {group.name}
              </option>
            ))}
          </select>
          <p className="mt-xs text-xs text-muted-foreground">
            A group shares one negotiated rate. Changing this changes what this institution&apos;s graduates
            are charged.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="notes">
            Notes
          </label>
          <Input id="notes" className="mt-xs" {...register("notes")} />
        </div>

        <label className="flex items-center gap-xs text-sm text-foreground">
          <input type="checkbox" className="accent-primary" {...register("isActive")} />
          Active
        </label>

        {error && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="flex justify-end gap-sm">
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

/**
 * Merging duplicates, which the POS "Other" box makes inevitable.
 *
 * Everything pointing at the duplicate is repointed at the one being kept, then
 * the duplicate is deactivated rather than deleted. Deleting would break the
 * historical sale lines that reference it — the graduate did study there, and
 * the record of what they were charged has to keep pointing somewhere.
 */
function MergeModal({
  source,
  candidates,
  onClose,
  onDone,
}: {
  readonly source: InstitutionRow;
  readonly candidates: readonly InstitutionRow[];
  readonly onClose: () => void;
  readonly onDone: (message: string) => void | Promise<void>;
}) {
  const [targetId, setTargetId] = useState("");
  const [search, setSearch] = useState("");

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows = term === "" ? candidates : candidates.filter((row) => row.name.toLowerCase().includes(term));
    return rows.slice(0, 50);
  }, [candidates, search]);

  const merge = useMutation({
    mutationFn: async () => {
      if (targetId === "") throw new Error("Pick the institution to keep");

      // Repoint every reference before touching the duplicate. Each of these is
      // its own statement rather than one transaction, because PostgREST has no
      // multi-statement transaction — so they run most-important-first, and a
      // failure part-way leaves the duplicate still active and mergeable again
      // rather than orphaning rows.
      for (const table of ["transaction_lines", "order_lines"] as const) {
        const { error } = await supabase
          .from(table)
          .update({ institution_id: targetId })
          .eq("institution_id", source.id);
        if (error) throw error;
      }

      const { error: facultyError } = await supabase
        .from("faculties")
        .update({ institution_id: targetId })
        .eq("institution_id", source.id);
      if (facultyError) throw facultyError;

      const { error: specError } = await supabase
        .from("institution_regalia_specs")
        .update({ institution_id: targetId })
        .eq("institution_id", source.id);
      if (specError) throw specError;

      const { error: deactivateError } = await supabase
        .from("institutions")
        .update({ is_active: false, notes: `Merged into another institution on ${new Date().toISOString().slice(0, 10)}.` })
        .eq("id", source.id);
      if (deactivateError) throw deactivateError;
    },
    onSuccess: () => {
      const target = candidates.find((row) => row.id === targetId);
      void onDone(`"${source.name}" merged into "${target?.name ?? "the selected institution"}" and deactivated.`);
    },
  });

  return (
    <Modal title={`Merge "${source.name}"`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Faculties, regalia specs and every past sale line pointing at{" "}
        <span className="font-medium text-foreground">{source.name}</span> move to the institution you keep.
        This one is then deactivated, not deleted — past sales have to keep pointing somewhere.
      </p>

      <div className="mt-md">
        <Input
          placeholder="Search for the institution to keep"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <div className="mt-sm max-h-64 overflow-y-auto rounded-md border border-border">
        {matches.map((row) => (
          <label
            key={row.id}
            className="flex cursor-pointer items-center gap-sm border-b border-border px-sm py-xs text-sm last:border-b-0 hover:bg-muted"
          >
            <input
              type="radio"
              name="merge-target"
              value={row.id}
              checked={targetId === row.id}
              onChange={() => setTargetId(row.id)}
              className="accent-primary"
            />
            <span className="text-foreground">{row.name}</span>
            {row.short_name && <span className="text-muted-foreground">({row.short_name})</span>}
          </label>
        ))}
        {matches.length === 0 && (
          <p className="px-sm py-md text-center text-sm text-muted-foreground">No institution matches.</p>
        )}
      </div>

      {merge.isError && <p className="mt-md text-sm text-danger-fg">{errorMessage(merge.error, "Merge failed")}</p>}

      <div className="mt-lg flex justify-end gap-sm">
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => merge.mutate()} disabled={targetId === "" || merge.isPending}>
          {merge.isPending ? "Merging..." : "Merge"}
        </Button>
      </div>
    </Modal>
  );
}
