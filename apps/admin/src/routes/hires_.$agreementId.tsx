import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { canPerform, formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { Button } from "@/components/ui/button";
import { EmptyState } from "../components/EmptyState";
import { WriteOffPanel } from "../components/WriteOffPanel";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";

export const Route = createFileRoute("/hires_/$agreementId")({
  component: HireAgreementDetail,
});

interface HireLineRow {
  id: string;
  qty_out: number;
  qty_returned: number;
  qty_lost: number;
  qty_damaged: number;
  deposit_cents_per_unit: number;
  product_variants: {
    size: string | null;
    type: string | null;
    academic_level: string | null;
    fabric: string | null;
    colour: string | null;
    products: { name: string } | null;
  } | null;
}

interface AgreementDetail {
  id: string;
  hire_start: string;
  due_date: string;
  ceremony_date: string | null;
  status: "active" | "partially_returned" | "returned" | "overdue" | "written_off";
  closed_at: string | null;
  customers: { full_name: string; phone: string; email: string | null } | null;
  institutions: { name: string } | null;
  hire_policies: {
    hire_period_days: number;
    grace_period_days: number;
    late_fee_cents_per_day: number;
    default_deposit_cents: number;
  } | null;
  hire_lines: HireLineRow[];
}

interface DepositLedgerRow {
  id: string;
  event: "held" | "refunded" | "forfeited" | "applied_to_fee";
  amount_cents: number;
  note: string | null;
  occurred_at: string;
}

interface HireReturnRow {
  id: string;
  occurred_at: string;
  note: string | null;
  staff: { full_name: string } | null;
}

const EVENT_LABEL: Record<DepositLedgerRow["event"], string> = {
  held: "Held",
  refunded: "Refunded",
  forfeited: "Forfeited",
  applied_to_fee: "Applied to fee",
};

function variantLabel(row: HireLineRow): string {
  const v = row.product_variants;
  const parts = [v?.products?.name, v?.size, v?.type, v?.academic_level, v?.colour, v?.fabric].filter(Boolean);
  return parts.join(" — ") || "Unnamed variant";
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg" });
}

function HireAgreementDetail() {
  const { agreementId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { role } = useAuth();

  const agreement = useQuery({
    queryKey: ["hire_agreements", agreementId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hire_agreements")
        .select(
          "id, hire_start, due_date, ceremony_date, status, closed_at, customers(full_name, phone, email), institutions(name), hire_policies(hire_period_days, grace_period_days, late_fee_cents_per_day, default_deposit_cents), hire_lines(id, qty_out, qty_returned, qty_lost, qty_damaged, deposit_cents_per_unit, product_variants(size, type, academic_level, colour, fabric, products(name)))",
        )
        .eq("id", agreementId)
        .single();
      if (error) throw error;
      return data as unknown as AgreementDetail;
    },
  });

  const ledger = useQuery({
    queryKey: ["deposit_ledger", agreementId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deposit_ledger")
        .select("id, event, amount_cents, note, occurred_at")
        .eq("hire_agreement_id", agreementId)
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return data as DepositLedgerRow[];
    },
  });

  const returns = useQuery({
    queryKey: ["hire_returns", agreementId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hire_returns")
        .select("id, occurred_at, note, staff(full_name)")
        .eq("hire_agreement_id", agreementId)
        .order("occurred_at", { ascending: false });
      if (error) throw error;
      return data as unknown as HireReturnRow[];
    },
  });

  const balance = ledger.data
    ? ledger.data.reduce((sum, row) => sum + (row.event === "held" ? row.amount_cents : -row.amount_cents), 0)
    : 0;

  const label = agreement.data?.customers?.full_name ?? "Hire agreement";
  const canWriteOff =
    role !== null &&
    canPerform(role, "deposit_forfeit") &&
    agreement.data !== undefined &&
    agreement.data.status !== "returned" &&
    agreement.data.status !== "written_off";

  return (
    <div>
      <PageHeader
        title={label}
        description='The agreement, its items and everything returned against it.'
        actions={
          <Button variant="ghost" onClick={() => void navigate({ to: "/hires" })}>
            Back to hires
          </Button>
        }
      />
      {agreement.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {agreement.isError && (
        <p className="text-sm text-danger-fg">
          {agreement.error instanceof Error ? agreement.error.message : "Failed to load this agreement"}
        </p>
      )}

      {agreement.isSuccess && agreement.data && (
        <div className="space-y-lg">
          <div className="grid grid-cols-2 gap-md text-sm sm:grid-cols-3">
            <div>
              <p className="text-xs uppercase text-muted-foreground">Phone</p>
              <p className="mt-xs text-foreground">{agreement.data.customers?.phone ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Institution</p>
              <p className="mt-xs text-foreground">{agreement.data.institutions?.name ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Status</p>
              <p className="mt-xs capitalize text-foreground">{agreement.data.status.replace("_", " ")}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Hire start</p>
              <p className="mt-xs text-foreground">{formatDate(agreement.data.hire_start)}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Due date</p>
              <p className="mt-xs text-foreground">{formatDate(agreement.data.due_date)}</p>
            </div>
            <div>
              <p className="text-xs uppercase text-muted-foreground">Ceremony date</p>
              <p className="mt-xs text-foreground">
                {agreement.data.ceremony_date ? formatDate(agreement.data.ceremony_date) : "—"}
              </p>
            </div>
          </div>

          <div>
            <h3 className="mb-sm text-sm font-semibold text-foreground">Items</h3>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-muted text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-sm py-sm">Item</th>
                    <th className="px-sm py-sm text-right">Out</th>
                    <th className="px-sm py-sm text-right">Returned</th>
                    <th className="px-sm py-sm text-right">Lost</th>
                    <th className="px-sm py-sm text-right">Damaged</th>
                    <th className="px-sm py-sm text-right">Outstanding</th>
                    <th className="px-sm py-sm text-right">Deposit / unit</th>
                  </tr>
                </thead>
                <tbody>
                  {agreement.data.hire_lines.map((line) => (
                    <tr key={line.id} className="border-t border-border">
                      <td className="px-sm py-sm text-foreground">{variantLabel(line)}</td>
                      <td className="px-sm py-sm text-right tabular-nums">{line.qty_out}</td>
                      <td className="px-sm py-sm text-right tabular-nums">{line.qty_returned}</td>
                      <td className="px-sm py-sm text-right tabular-nums">{line.qty_lost}</td>
                      <td className="px-sm py-sm text-right tabular-nums">{line.qty_damaged}</td>
                      <td className="px-sm py-sm text-right tabular-nums font-medium">
                        {line.qty_out - line.qty_returned - line.qty_lost - line.qty_damaged}
                      </td>
                      <td className="px-sm py-sm text-right tabular-nums">{formatZar(line.deposit_cents_per_unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <div className="mb-sm flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">Deposit ledger</h3>
              <p className="text-sm font-medium text-foreground">Balance held: {formatZar(Math.max(0, balance))}</p>
            </div>
            {ledger.isSuccess && ledger.data.length === 0 && (
              <EmptyState title="No deposit events yet" description="Held/refunded/forfeited/applied-to-fee events will appear here as this hire progresses." />
            )}
            {ledger.isSuccess && ledger.data.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-sm py-sm">When</th>
                      <th className="px-sm py-sm">Event</th>
                      <th className="px-sm py-sm text-right">Amount</th>
                      <th className="px-sm py-sm">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.data.map((row) => (
                      <tr key={row.id} className="border-t border-border">
                        <td className="whitespace-nowrap px-sm py-sm text-muted-foreground">{formatDateTime(row.occurred_at)}</td>
                        <td className="px-sm py-sm text-foreground">{EVENT_LABEL[row.event]}</td>
                        <td className="px-sm py-sm text-right tabular-nums">{formatZar(row.amount_cents)}</td>
                        <td className="px-sm py-sm text-muted-foreground">{row.note ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {returns.isSuccess && returns.data.length > 0 && (
            <div>
              <h3 className="mb-sm text-sm font-semibold text-foreground">Return visits</h3>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-sm py-sm">When</th>
                      <th className="px-sm py-sm">Staff</th>
                      <th className="px-sm py-sm">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {returns.data.map((row) => (
                      <tr key={row.id} className="border-t border-border">
                        <td className="whitespace-nowrap px-sm py-sm text-muted-foreground">{formatDateTime(row.occurred_at)}</td>
                        <td className="px-sm py-sm text-muted-foreground">{row.staff?.full_name ?? "—"}</td>
                        <td className="px-sm py-sm text-muted-foreground">{row.note ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {canWriteOff && (
            <WriteOffPanel
              hireAgreementId={agreement.data.id}
              depositHeldCents={Math.max(0, balance)}
              onDone={async () => {
                await queryClient.invalidateQueries({ queryKey: ["hire_agreements"] });
                await queryClient.invalidateQueries({ queryKey: ["deposit_ledger", agreementId] });
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
