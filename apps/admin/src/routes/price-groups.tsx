import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { supabase } from "../lib/supabase";
import { errorMessage } from "../lib/errorMessage";

export const Route = createFileRoute("/price-groups")({
  component: PriceGroupsPage,
});

interface Group {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

interface Member {
  id: string;
  name: string;
  short_name: string | null;
  price_group_id: string | null;
}

function PriceGroupsPage() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Group | "new" | null>(null);
  const [managing, setManaging] = useState<Group | null>(null);

  const groups = useQuery({
    queryKey: ["institution-price-groups", "admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_price_groups")
        .select("id, code, name, description, is_active")
        .order("code");
      if (error) throw error;
      return data as Group[];
    },
  });

  const institutions = useQuery({
    queryKey: ["institutions", "for-groups"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institutions")
        .select("id, name, short_name, price_group_id")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data as Member[];
    },
  });

  /** How many price lists point at each group — the blast radius of a change. */
  const listCounts = useQuery({
    queryKey: ["price-list-scope-counts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("price_list_scopes")
        .select("scope_id")
        .eq("scope_type", "institution_group");
      if (error) throw error;
      const counts = new Map<string, number>();
      for (const row of data as { scope_id: string | null }[]) {
        if (row.scope_id === null) continue;
        counts.set(row.scope_id, (counts.get(row.scope_id) ?? 0) + 1);
      }
      return counts;
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: { id?: string; code: string; name: string; description: string }) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        description: values.description.trim() === "" ? null : values.description.trim(),
      };
      const { error } = values.id
        ? await supabase.from("institution_price_groups").update(payload).eq("id", values.id)
        : await supabase.from("institution_price_groups").insert(payload);
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["institution-price-groups"] });
      setEditing(null);
    },
  });

  const membersByGroup = useMemo(() => {
    const map = new Map<string, Member[]>();
    for (const row of institutions.data ?? []) {
      if (row.price_group_id === null) continue;
      map.set(row.price_group_id, [...(map.get(row.price_group_id) ?? []), row]);
    }
    return map;
  }, [institutions.data]);

  return (
    <div>
      <PageHeader
        title="Price groups"
        description="Institutions that share one negotiated rate. A group's price list applies to every member, so moving an institution between groups changes what its graduates are charged."
        actions={<Button onClick={() => setEditing("new")}>Add group</Button>}
      />

      {groups.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {groups.isError && <p className="text-sm text-danger-fg">{errorMessage(groups.error, "Failed to load price groups")}</p>}

      {groups.isSuccess && groups.data.length === 0 && (
        <EmptyState
          title="No price groups yet"
          description="A group exists so several institutions can share one price list instead of maintaining the same figures separately for each."
          action={<Button onClick={() => setEditing("new")}>Add the first one</Button>}
        />
      )}

      {groups.isSuccess && groups.data.length > 0 && (
        <div className="space-y-md">
          {groups.data.map((group) => {
            const members = membersByGroup.get(group.id) ?? [];
            const lists = listCounts.data?.get(group.id) ?? 0;
            return (
              <Card key={group.id} className="p-md">
                <div className="flex items-start justify-between gap-md">
                  <div className="min-w-0">
                    <div className="flex items-center gap-sm">
                      <Badge variant="outline">{group.code}</Badge>
                      <h2 className="text-base font-semibold text-foreground">{group.name}</h2>
                    </div>
                    {group.description !== null && (
                      <p className="mt-xs text-sm text-muted-foreground">{group.description}</p>
                    )}
                    <p className="mt-sm text-xs text-muted-foreground">
                      {lists === 0 ? (
                        <span title="Nothing prices off this group yet, so membership has no effect on any charge">
                          No price list uses this group yet
                        </span>
                      ) : (
                        `${lists} price list${lists === 1 ? "" : "s"} priced off this group`
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 space-x-sm">
                    <Button variant="link" size="sm" onClick={() => setEditing(group)}>
                      Edit
                    </Button>
                    <Button variant="link" size="sm" onClick={() => setManaging(group)}>
                      Manage members
                    </Button>
                  </div>
                </div>

                <div className="mt-md flex flex-wrap gap-xs">
                  {members.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No institutions in this group — its prices apply to nobody.
                    </p>
                  )}
                  {members.map((member) => (
                    <Badge key={member.id} variant="secondary">
                      {member.short_name ?? member.name}
                    </Badge>
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && (
        <GroupFormModal
          group={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
          submitting={upsert.isPending}
          error={upsert.isError ? errorMessage(upsert.error, "Save failed") : null}
        />
      )}

      {managing && (
        <MembersModal
          group={managing}
          institutions={institutions.data ?? []}
          listCount={listCounts.data?.get(managing.id) ?? 0}
          onClose={() => setManaging(null)}
          onSaved={async () => {
            setManaging(null);
            await queryClient.invalidateQueries({ queryKey: ["institutions"] });
          }}
        />
      )}
    </div>
  );
}

function GroupFormModal({
  group,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly group: Group | null;
  readonly onClose: () => void;
  readonly onSubmit: (values: { code: string; name: string; description: string }) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const [code, setCode] = useState(group?.code ?? "");
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");

  return (
    <Modal title={group ? "Edit price group" : "Add price group"} onClose={onClose}>
      <div className="space-y-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="group-code">
            Code
          </label>
          <Input
            id="group-code"
            autoFocus
            className="mt-xs"
            placeholder="GROUP_A"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <p className="mt-xs text-xs text-muted-foreground">
            How the CSV files refer to this group. Short and stable — changing it breaks existing import files.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="group-name">
            Name
          </label>
          <Input id="group-name" className="mt-xs" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="group-description">
            Description
          </label>
          <Input
            id="group-description"
            className="mt-xs"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        {error && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="flex justify-end gap-sm">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => onSubmit({ code, name, description })}
            disabled={code.trim() === "" || name.trim() === "" || submitting}
          >
            {submitting ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Membership, with the §7 warning attached.
 *
 * Moving an institution in or out of a group silently re-prices every future
 * sale to its graduates. That is invisible from this screen unless it is said
 * out loud, so the modal counts what is about to change and refuses to be
 * confirmed until the person has seen it.
 */
function MembersModal({
  group,
  institutions,
  listCount,
  onClose,
  onSaved,
}: {
  readonly group: Group;
  readonly institutions: readonly Member[];
  readonly listCount: number;
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    () => new Set(institutions.filter((row) => row.price_group_id === group.id).map((row) => row.id)),
  );

  const originallyIn = useMemo(
    () => new Set(institutions.filter((row) => row.price_group_id === group.id).map((row) => row.id)),
    [institutions, group.id],
  );

  const adding = [...selected].filter((id) => !originallyIn.has(id));
  const removing = [...originallyIn].filter((id) => !selected.has(id));
  // Joining a group an institution is not currently in means leaving whichever
  // group it was in — worth naming, because it is a second change nobody asked
  // for explicitly.
  const leavingAnother = adding
    .map((id) => institutions.find((row) => row.id === id))
    .filter((row): row is Member => row !== undefined && row.price_group_id !== null);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term === "") return institutions;
    return institutions.filter(
      (row) => row.name.toLowerCase().includes(term) || (row.short_name ?? "").toLowerCase().includes(term),
    );
  }, [institutions, search]);

  const save = useMutation({
    mutationFn: async () => {
      if (adding.length > 0) {
        const { error } = await supabase
          .from("institutions")
          .update({ price_group_id: group.id })
          .in("id", adding);
        if (error) throw error;
      }
      if (removing.length > 0) {
        const { error } = await supabase
          .from("institutions")
          .update({ price_group_id: null })
          .in("id", removing);
        if (error) throw error;
      }
    },
    onSuccess: onSaved,
  });

  const changeCount = adding.length + removing.length;

  return (
    <Modal title={`Members of ${group.code}`} onClose={onClose}>
      <Input
        placeholder="Search institutions"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />

      <div className="mt-sm max-h-72 overflow-y-auto rounded-md border border-border">
        {visible.map((row) => {
          const inThisGroup = selected.has(row.id);
          const inAnother = row.price_group_id !== null && row.price_group_id !== group.id;
          return (
            <label
              key={row.id}
              className="flex cursor-pointer items-center gap-sm border-b border-border px-sm py-xs text-sm last:border-b-0 hover:bg-muted"
            >
              <input
                type="checkbox"
                className="accent-primary"
                checked={inThisGroup}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(row.id);
                  else next.delete(row.id);
                  setSelected(next);
                }}
              />
              <span className="text-foreground">{row.name}</span>
              {row.short_name && <span className="text-muted-foreground">({row.short_name})</span>}
              {inAnother && !inThisGroup && (
                <span className="ml-auto text-xs text-muted-foreground">in another group</span>
              )}
            </label>
          );
        })}
      </div>

      {changeCount > 0 && (
        <div className="mt-md rounded-md bg-warning-bg px-sm py-sm text-sm text-warning-fg">
          <p className="font-medium">
            This changes what {changeCount} institution{changeCount === 1 ? "" : "s"} charge
            {changeCount === 1 ? "s" : ""} its graduates.
          </p>
          <ul className="mt-xs list-inside list-disc space-y-xs text-xs">
            {adding.length > 0 && (
              <li>
                {adding.length} joining {group.code}
                {listCount === 0
                  ? " — but no price list uses this group yet, so nothing changes until one does"
                  : `, and will be priced off the ${listCount} list${listCount === 1 ? "" : "s"} that use it`}
              </li>
            )}
            {leavingAnother.length > 0 && (
              <li>
                {leavingAnother.length} of those {leavingAnother.length === 1 ? "is" : "are"} leaving another
                group to do it
              </li>
            )}
            {removing.length > 0 && (
              <li>
                {removing.length} leaving {group.code} — they fall back to their variants&apos; own prices
                unless another list covers them
              </li>
            )}
          </ul>
          <p className="mt-xs text-xs">Past sales are unaffected; they keep the price they were charged.</p>
        </div>
      )}

      {save.isError && <p className="mt-md text-sm text-danger-fg">{errorMessage(save.error, "Save failed")}</p>}

      <div className="mt-lg flex justify-end gap-sm">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={() => save.mutate()} disabled={changeCount === 0 || save.isPending}>
          {save.isPending ? "Saving..." : changeCount === 0 ? "No changes" : `Apply ${changeCount} change${changeCount === 1 ? "" : "s"}`}
        </Button>
      </div>
    </Modal>
  );
}
