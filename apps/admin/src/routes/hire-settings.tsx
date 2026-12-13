import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { formatZar, parseZarToCents } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "../lib/auth";
import { useExplicitBranchId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";
import { deleteOrDeactivate, reactivate } from "../lib/deleteOrDeactivate";

export const Route = createFileRoute("/hire-settings")({
  component: HireSettingsPage,
});

interface HirePolicyRow {
  id: string;
  effective_from: string;
  hire_period_days: number;
  grace_period_days: number;
  late_fee_cents_per_day: number;
  default_deposit_cents: number;
  note: string | null;
}

interface DamageTierRow {
  id: string;
  label: string;
  condition: "damaged" | "lost";
  basis: "fixed_cents" | "pct_of_deposit" | "pct_of_replacement";
  amount_cents: number | null;
  percent_bp: number | null;
  is_active: boolean;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

/** Surfaces the real Postgrest/validation reason instead of a generic "Save failed". */
function HireSettingsPage() {
  const storeId = useExplicitBranchId();

  // Both sections below describe one branch's policy. With no branch chosen
  // they would show the login's own shop under a heading that says otherwise,
  // which is the mistake this page would make silently.
  if (storeId === null) {
    return (
      <div>
        <PageHeader title="Policies" />
        <EmptyState
          title="Choose a branch"
          description="These terms belong to one branch — hire period, lay-buy term and damage fees are decided per shop. Pick a branch in the top bar."
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Policies"
        description="Hire checkout, lay-buy and damage/loss fee capture are each blocked at the register until their terms are set here — no guessed defaults."
      />
      <HirePolicySection />
      <div className="mt-2xl">
        <LayBuySection />
      </div>
      <div className="mt-2xl">
        <DamageFeeTiersSection />
      </div>
    </div>
  );
}


/* ---------------------------------------------------------------------- */
/* Lay-buy terms — effective-dated and insert-only, like the hire policy.  */
/* Changing a term must not rewrite what a running lay-buy agreed to.      */
/* ---------------------------------------------------------------------- */

const layBuySchema = z.object({
  termDays: z.string().refine((v) => /^\d+$/.test(v) && Number(v) > 0, "Whole number of days, e.g. 90"),
  // Blank is meaningful and is not zero: it means no minimum has been set.
  minimumDeposit: z
    .string()
    .refine((v) => {
      if (v.trim() === "") return true;
      try {
        parseZarToCents(v);
        return true;
      } catch {
        return false;
      }
    }, { message: "Leave blank for no minimum, or write a rand amount like 200.00" }),
  note: z.string(),
});
type LayBuyFormValues = z.infer<typeof layBuySchema>;

interface LayBuyPolicyRow {
  id: string;
  effective_from: string;
  term_days: number;
  minimum_deposit_cents: number | null;
  note: string | null;
}

function LayBuySection() {
  const { role } = useAuth();
  const storeId = useExplicitBranchId();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const canEdit = role === "owner" || role === "manager";

  const policy = useQuery({
    queryKey: ["lay_buy_policies", "all", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("lay_buy_policies")
        .select("id, effective_from, term_days, minimum_deposit_cents, note")
        .eq("store_id", storeId ?? "")
        .order("effective_from", { ascending: false });
      if (error) throw error;
      return data as LayBuyPolicyRow[];
    },
  });
  const current = policy.data?.[0] ?? null;

  const setPolicy = useMutation({
    mutationFn: async (values: LayBuyFormValues) => {
      if (!storeId) throw new Error("No store scope on this session");
      const { error } = await supabase.from("lay_buy_policies").insert({
        store_id: storeId,
        effective_from: new Date().toISOString(),
        term_days: Number.parseInt(values.termDays, 10),
        // Null, not zero. "No minimum set" and "the minimum is nothing" are
        // different facts and the till says so to the cashier.
        minimum_deposit_cents: values.minimumDeposit.trim() === "" ? null : parseZarToCents(values.minimumDeposit),
        note: values.note.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["lay_buy_policies"] });
      setFormOpen(false);
    },
  });

  return (
    <section>
      <div className="mb-md flex items-center justify-between">
        <h2 className="text-xl font-semibold text-foreground">Lay-buy terms</h2>
        {canEdit && <Button onClick={() => setFormOpen(true)}>{current ? "Set new terms" : "Set lay-buy terms"}</Button>}
      </div>

      {policy.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {policy.isSuccess && !current && (
        <EmptyState
          title="No lay-buy terms configured"
          description="The till refuses to start a lay-buy at this branch until these are set — how long a customer has to pay is a promise about a date, and is not guessed."
        />
      )}

      {policy.isSuccess && current && (
        <Card className="grid grid-cols-2 gap-md p-lg">
          <div>
            <p className="text-xs uppercase text-muted-foreground">Time to pay</p>
            <p className="mt-xs text-lg font-medium text-foreground">{current.term_days} days</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Minimum deposit</p>
            <p className="mt-xs text-lg font-medium text-foreground">
              {current.minimum_deposit_cents === null ? "None set" : formatZar(current.minimum_deposit_cents)}
            </p>
          </div>
          <div className="col-span-2">
            <p className="text-xs uppercase text-muted-foreground">Effective from</p>
            <p className="mt-xs text-sm text-foreground">{formatDate(current.effective_from)}</p>
            {current.note && <p className="mt-xs text-sm text-muted-foreground">{current.note}</p>}
          </div>
        </Card>
      )}

      {setPolicy.error && (
        <p className="mt-md text-sm text-danger-fg">{errorMessage(setPolicy.error)}</p>
      )}

      {formOpen && (
        <LayBuyForm
          current={current}
          pending={setPolicy.isPending}
          onSubmit={(values) => setPolicy.mutate(values)}
          onClose={() => setFormOpen(false)}
        />
      )}
    </section>
  );
}

function LayBuyForm({
  current,
  pending,
  onSubmit,
  onClose,
}: {
  readonly current: LayBuyPolicyRow | null;
  readonly pending: boolean;
  readonly onSubmit: (values: LayBuyFormValues) => void;
  readonly onClose: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LayBuyFormValues>({
    resolver: zodResolver(layBuySchema),
    defaultValues: {
      termDays: String(current?.term_days ?? 90),
      minimumDeposit:
        current?.minimum_deposit_cents == null ? "" : (current.minimum_deposit_cents / 100).toFixed(2),
      note: "",
    },
  });

  return (
    <Modal title={current ? "Set new lay-buy terms" : "Set lay-buy terms"} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        These apply to lay-buys started from now on. A lay-buy already running keeps the terms it was agreed
        under — changing this never rewrites an existing agreement.
      </p>

      <label className="mt-lg block text-sm font-medium text-foreground">How long to pay (days)</label>
      <Input className="mt-xs" {...register("termDays")} />
      {errors.termDays && <p className="mt-xs text-sm text-danger-fg">{errors.termDays.message}</p>}

      <label className="mt-md block text-sm font-medium text-foreground">Minimum deposit (optional)</label>
      <Input className="mt-xs" placeholder="Leave blank for no minimum" {...register("minimumDeposit")} />
      {errors.minimumDeposit && <p className="mt-xs text-sm text-danger-fg">{errors.minimumDeposit.message}</p>}
      <p className="mt-xs text-xs text-muted-foreground">
        Blank means a customer can start a lay-buy with nothing down. That is different from setting it to
        R0.00, and the till tells the cashier which it is.
      </p>

      <label className="mt-md block text-sm font-medium text-foreground">Note (optional)</label>
      <Textarea className="mt-xs" {...register("note")} />

      <Button className="mt-lg w-full" disabled={pending} onClick={handleSubmit(onSubmit)}>
        {pending ? "Saving..." : "Save terms"}
      </Button>
    </Modal>
  );
}

/* ---------------------------------------------------------------------- */
/* Hire policy — effective-dated, insert-only (ADR-007). No delete/edit:  */
/* changing a fee creates a new row, it never rewrites what a past hire   */
/* owed.                                                                  */
/* ---------------------------------------------------------------------- */

const rand = () =>
  z.string().refine(
    (value) => {
      try {
        parseZarToCents(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: "Enter a plain rand amount, e.g. 250.00" },
  );

const policySchema = z.object({
  hirePeriodDays: z.string().refine((v) => /^\d+$/.test(v) && Number(v) > 0, "Whole number of days, e.g. 3"),
  gracePeriodDays: z.string().refine((v) => v.trim() === "" || /^\d+$/.test(v), "Whole number only"),
  lateFeePerDay: rand(),
  defaultDeposit: rand(),
  note: z.string(),
});
type PolicyFormValues = z.infer<typeof policySchema>;

function HirePolicySection() {
  const { role } = useAuth();
  const storeId = useExplicitBranchId();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const canEdit = role === "owner" || role === "manager";

  const policy = useQuery({
    queryKey: ["hire_policies", "all", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hire_policies")
        .select("id, effective_from, hire_period_days, grace_period_days, late_fee_cents_per_day, default_deposit_cents, note")
        // Scoped to the branch. Unfiltered, an owner viewing all branches saw
        // every policy merged and `[0]` took whichever was set most recently
        // anywhere — so one shop's deposit could be shown, and edited, as
        // another's.
        .eq("store_id", storeId ?? "")
        .order("effective_from", { ascending: false });
      if (error) throw error;
      return data as HirePolicyRow[];
    },
  });
  const current = policy.data?.[0] ?? null;
  const history = policy.data?.slice(1) ?? [];

  const setPolicy = useMutation({
    mutationFn: async (values: PolicyFormValues) => {
      if (!storeId) throw new Error("No store scope on this session");
      const { error } = await supabase.from("hire_policies").insert({
        store_id: storeId,
        effective_from: new Date().toISOString(),
        hire_period_days: Number.parseInt(values.hirePeriodDays, 10),
        grace_period_days: values.gracePeriodDays.trim() === "" ? 0 : Number.parseInt(values.gracePeriodDays, 10),
        late_fee_cents_per_day: parseZarToCents(values.lateFeePerDay),
        default_deposit_cents: parseZarToCents(values.defaultDeposit),
        note: values.note.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["hire_policies"] });
      setFormOpen(false);
    },
  });

  return (
    <section>
      <div className="mb-md flex items-center justify-between">
        <h2 className="text-xl font-semibold text-foreground">Hire policy</h2>
        {canEdit && (
          <Button onClick={() => setFormOpen(true)}>{current ? "Set new policy" : "Set hire policy"}</Button>
        )}
      </div>

      {policy.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {policy.isSuccess && !current && (
        <EmptyState
          title="No hire policy configured"
          description="Hire checkout is blocked until a manager sets one — hire period, grace period, late fee per day, and default deposit all need real numbers, not a guessed default (ADR-007)."
        />
      )}

      {policy.isSuccess && current && (
        <Card className="grid grid-cols-2 gap-md p-lg sm:grid-cols-4">
          <div>
            <p className="text-xs uppercase text-muted-foreground">Hire period</p>
            <p className="mt-xs text-lg font-medium text-foreground">{current.hire_period_days} days</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Grace period</p>
            <p className="mt-xs text-lg font-medium text-foreground">{current.grace_period_days} days</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Late fee / day</p>
            <p className="mt-xs text-lg font-medium text-foreground">{formatZar(current.late_fee_cents_per_day)}</p>
          </div>
          <div>
            <p className="text-xs uppercase text-muted-foreground">Default deposit</p>
            <p className="mt-xs text-lg font-medium text-foreground">{formatZar(current.default_deposit_cents)}</p>
          </div>
          <div className="col-span-2 sm:col-span-4">
            <p className="text-xs uppercase text-muted-foreground">Effective from</p>
            <p className="mt-xs text-sm text-foreground">{formatDate(current.effective_from)}</p>
            {current.note && <p className="mt-xs text-sm text-muted-foreground">{current.note}</p>}
          </div>
        </Card>
      )}

      {history.length > 0 && (
        <div className="mt-lg">
          <h3 className="mb-sm text-sm font-semibold text-foreground">Policy history</h3>
          <p className="mb-sm text-sm text-muted-foreground">
            Past rates, kept for the record — never edited or deleted (ADR-007). Each hire's fee was
            calculated from whichever policy was in effect on its own date, not from what's shown above.
          </p>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Effective from</th>
                  <th className="px-md py-sm text-right">Hire period</th>
                  <th className="px-md py-sm text-right">Grace period</th>
                  <th className="px-md py-sm text-right">Late fee / day</th>
                  <th className="px-md py-sm text-right">Default deposit</th>
                  <th className="px-md py-sm">Note</th>
                </tr>
              </thead>
              <tbody>
                {history.map((row) => (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-md py-sm text-foreground">{formatDate(row.effective_from)}</td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">{row.hire_period_days} days</td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">{row.grace_period_days} days</td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">{formatZar(row.late_fee_cents_per_day)}</td>
                    <td className="px-md py-sm text-right tabular-nums text-muted-foreground">{formatZar(row.default_deposit_cents)}</td>
                    <td className="px-md py-sm text-muted-foreground">{row.note ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {formOpen && (
        <PolicyFormModal
          onClose={() => setFormOpen(false)}
          onSubmit={(values) => setPolicy.mutate(values)}
          submitting={setPolicy.isPending}
          error={setPolicy.isError ? errorMessage(setPolicy.error) : null}
        />
      )}
    </section>
  );
}

function PolicyFormModal({
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly onClose: () => void;
  readonly onSubmit: (values: PolicyFormValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PolicyFormValues>({
    resolver: zodResolver(policySchema),
    defaultValues: {
      hirePeriodDays: "",
      gracePeriodDays: "",
      // The client gave real numbers for these two (OQ11: R100/day; B6: R250 deposit)
      // — pre-filled as an editable starting point, not hardcoded into a migration.
      lateFeePerDay: "100.00",
      defaultDeposit: "250.00",
      note: "",
    },
  });

  const field = (name: keyof PolicyFormValues, label: string, placeholder?: string) => (
    <div>
      <label className="block text-sm font-medium text-foreground" htmlFor={name}>
        {label}
      </label>
      <Input id={name} placeholder={placeholder} className="mt-xs" {...register(name)} />
      {errors[name] && <p className="mt-xs text-sm text-danger-fg">{errors[name]?.message}</p>}
    </div>
  );

  return (
    <Modal title="Set hire policy" onClose={onClose}>
      <p className="mb-md text-sm text-muted-foreground">
        This creates a new effective-dated policy — it never edits the current one, so past hires keep the fee that
        applied at the time (ADR-007).
      </p>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid grid-cols-2 gap-md">
        {field("hirePeriodDays", "Hire period (days)", "e.g. 3")}
        {field("gracePeriodDays", "Grace period (days)", "0")}
        {field("lateFeePerDay", "Late fee per item / day (R)")}
        {field("defaultDeposit", "Default deposit (R)")}
        <div className="col-span-2">
          <label className="block text-sm font-medium text-foreground" htmlFor="note">
            Note (optional)
          </label>
          <Textarea id="note" rows={2} className="mt-xs" {...register("note")} />
        </div>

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

/* ---------------------------------------------------------------------- */
/* Damage & loss fee tiers — deliberately empty by default (OQ10). Plain  */
/* CRUD, same shape as categories.tsx/products.tsx.                      */
/* ---------------------------------------------------------------------- */

const CONDITIONS = ["damaged", "lost"] as const;
const BASES = [
  { value: "fixed_cents", label: "Fixed amount" },
  { value: "pct_of_deposit", label: "% of deposit" },
  { value: "pct_of_replacement", label: "% of replacement value" },
] as const;

const tierSchema = z
  .object({
    label: z.string().trim().min(1, "Label is required"),
    condition: z.enum(CONDITIONS),
    basis: z.enum(["fixed_cents", "pct_of_deposit", "pct_of_replacement"]),
    amount: z.string(),
  })
  .refine(
    (values) => {
      if (values.basis === "fixed_cents") {
        try {
          parseZarToCents(values.amount || "0");
          return values.amount.trim() !== "";
        } catch {
          return false;
        }
      }
      const pct = Number(values.amount);
      return values.amount.trim() !== "" && Number.isFinite(pct) && pct >= 0 && pct <= 100;
    },
    { message: "Enter a rand amount (fixed) or a percentage 0-100", path: ["amount"] },
  );
type TierFormValues = z.infer<typeof tierSchema>;

function basisLabel(basis: DamageTierRow["basis"]): string {
  return BASES.find((b) => b.value === basis)?.label ?? basis;
}

function tierAmountLabel(tier: DamageTierRow): string {
  if (tier.basis === "fixed_cents") return tier.amount_cents !== null ? formatZar(tier.amount_cents) : "—";
  return tier.percent_bp !== null ? `${(tier.percent_bp / 100).toFixed(0)}%` : "—";
}

function DamageFeeTiersSection() {
  const storeId = useExplicitBranchId();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<DamageTierRow | "new" | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const tiers = useQuery({
    queryKey: ["damage_fee_tiers", showInactive, storeId],
    queryFn: async () => {
      let query = supabase
        .from("damage_fee_tiers")
        .select("id, label, condition, basis, amount_cents, percent_bp, is_active")
        // RLS already narrows an owner to their active branch, and the page
        // refuses to render without one — this states the intent in the query
        // rather than leaving it to two things elsewhere.
        .eq("store_id", storeId ?? "")
        .order("sort_order")
        .order("label");
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as DamageTierRow[];
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: TierFormValues & { id?: string }) => {
      if (!storeId) throw new Error("No store scope on this session");
      const payload = {
        label: values.label.trim(),
        condition: values.condition,
        basis: values.basis,
        amount_cents: values.basis === "fixed_cents" ? parseZarToCents(values.amount) : null,
        percent_bp: values.basis === "fixed_cents" ? null : Math.round(Number(values.amount) * 100),
      };
      if (values.id) {
        const { error } = await supabase.from("damage_fee_tiers").update(payload).eq("id", values.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("damage_fee_tiers").insert({ ...payload, store_id: storeId });
        if (error) throw error;
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["damage_fee_tiers"] });
      setEditing(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteOrDeactivate("damage_fee_tiers", id),
    onSuccess: async (outcome) => {
      await queryClient.invalidateQueries({ queryKey: ["damage_fee_tiers"] });
      setNotice(outcome.deleted ? "Tier deleted." : outcome.reason);
    },
  });

  const reactivateMutation = useMutation({
    mutationFn: (id: string) => reactivate("damage_fee_tiers", id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["damage_fee_tiers"] }),
  });

  return (
    <section>
      <div className="mb-md flex items-center justify-between">
        <h2 className="text-xl font-semibold text-foreground">Damage &amp; loss fee tiers</h2>
        <div className="flex items-center gap-md">
          <label className="flex items-center gap-xs text-sm text-muted-foreground">
            <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="accent-primary" />
            Show inactive
          </label>
          <Button onClick={() => setEditing("new")}>Add tier</Button>
        </div>
      </div>

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {tiers.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}

      {tiers.isSuccess && tiers.data.length === 0 && (
        <EmptyState
          title="No damage/loss fee tiers yet"
          description='The client’s answer ("damaged, lost, tiered etc") isn’t a rule we can implement without inventing the numbers. A return flagged damaged or lost blocks fee capture until at least one tier exists here.'
        />
      )}

      {tiers.isSuccess && tiers.data.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Label</th>
                <th className="px-md py-sm">Condition</th>
                <th className="px-md py-sm">Basis</th>
                <th className="px-md py-sm">Amount</th>
                <th className="px-md py-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {tiers.data.map((tier) => (
                <tr key={tier.id} className={`border-t border-border ${!tier.is_active ? "opacity-50" : ""}`}>
                  <td className="px-md py-sm text-foreground">
                    {tier.label}
                    {!tier.is_active && <span className="ml-sm text-xs text-muted-foreground">(inactive)</span>}
                  </td>
                  <td className="px-md py-sm capitalize text-muted-foreground">{tier.condition}</td>
                  <td className="px-md py-sm text-muted-foreground">{basisLabel(tier.basis)}</td>
                  <td className="px-md py-sm text-muted-foreground">{tierAmountLabel(tier)}</td>
                  <td className="px-md py-sm text-right">
                    {tier.is_active ? (
                      <>
                        <Button variant="link" size="sm" onClick={() => setEditing(tier)}>
                          Edit
                        </Button>
                        <Button
                          variant="link"
                          size="sm"
                          className="text-danger-fg"
                          onClick={() => {
                            if (confirm(`Delete "${tier.label}"? If it's in use, it will be deactivated instead.`)) {
                              deleteMutation.mutate(tier.id);
                            }
                          }}
                        >
                          Delete
                        </Button>
                      </>
                    ) : (
                      <Button variant="link" size="sm" onClick={() => reactivateMutation.mutate(tier.id)}>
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
        <TierFormModal
          tier={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
          submitting={upsert.isPending}
          error={upsert.isError ? errorMessage(upsert.error) : null}
        />
      )}
    </section>
  );
}

function TierFormModal({
  tier,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly tier: DamageTierRow | null;
  readonly onClose: () => void;
  readonly onSubmit: (values: TierFormValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<TierFormValues>({
    resolver: zodResolver(tierSchema),
    defaultValues: {
      label: tier?.label ?? "",
      condition: tier?.condition ?? "damaged",
      basis: tier?.basis ?? "fixed_cents",
      amount:
        tier === null
          ? ""
          : tier.basis === "fixed_cents"
            ? tier.amount_cents !== null
              ? (tier.amount_cents / 100).toFixed(2)
              : ""
            : tier.percent_bp !== null
              ? (tier.percent_bp / 100).toString()
              : "",
    },
  });
  const basis = watch("basis");

  return (
    <Modal title={tier ? "Edit tier" : "Add tier"} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid grid-cols-2 gap-md">
        <div className="col-span-2">
          <label className="block text-sm font-medium text-foreground" htmlFor="label">
            Label
          </label>
          <Input id="label" autoFocus className="mt-xs" {...register("label")} />
          {errors.label && <p className="mt-xs text-sm text-danger-fg">{errors.label.message}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="condition">
            Applies to
          </label>
          <Controller
            name="condition"
            control={control}
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="condition" className="mt-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="damaged">Damaged</SelectItem>
                  <SelectItem value="lost">Lost</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="basis">
            Basis
          </label>
          <Controller
            name="basis"
            control={control}
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="basis" className="mt-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BASES.map((b) => (
                    <SelectItem key={b.value} value={b.value}>
                      {b.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </div>

        <div className="col-span-2">
          <label className="block text-sm font-medium text-foreground" htmlFor="amount">
            {basis === "fixed_cents" ? "Amount (R)" : "Percentage (0-100)"}
          </label>
          <Input
            id="amount"
            placeholder={basis === "fixed_cents" ? "e.g. 500.00" : "e.g. 50"}
            className="mt-xs"
            {...register("amount")}
          />
          {errors.amount && <p className="mt-xs text-sm text-danger-fg">{errors.amount.message}</p>}
        </div>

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
