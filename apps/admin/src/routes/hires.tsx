import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Pagination } from "../components/Pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "../lib/errorMessage";
import { GUARD_LIMIT, PAGE_SIZE, fetchPaged } from "../lib/paged";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/hires")({
  component: HiresPage,
});

type HireStatus = "active" | "partially_returned" | "returned" | "overdue" | "written_off";

interface HireLineSummary {
  qty_out: number;
  qty_returned: number;
  qty_lost: number;
  qty_damaged: number;
}

interface HireAgreementRow {
  id: string;
  hire_start: string;
  due_date: string;
  ceremony_date: string | null;
  status: Exclude<HireStatus, "overdue">;
  institution_id: string | null;
  customers: { full_name: string; phone: string } | null;
  institutions: { name: string } | null;
  hire_lines: HireLineSummary[];
}

interface InstitutionOption {
  id: string;
  name: string;
}

const STATUS_FILTERS: { value: "all" | HireStatus; label: string }[] = [
  { value: "all", label: "All statuses" },
  { value: "active", label: "Active" },
  { value: "partially_returned", label: "Partially returned" },
  { value: "overdue", label: "Overdue" },
  { value: "returned", label: "Returned" },
  { value: "written_off", label: "Written off" },
];

/**
 * `overdue`/`written_off` are declared status values, but nothing in this codebase
 * ever writes `overdue` — there is no scheduled job to flip it (see hire.sql's own
 * comment on hire_agreements.status). It's computed here instead of trusted from
 * the column, same way stock levels are derived rather than read off a stored total.
 */
function daysOverdue(dueDate: string, status: HireAgreementRow["status"]): number {
  if (status === "returned" || status === "written_off") return 0;
  const due = new Date(`${dueDate}T00:00:00`);
  const diffMs = Date.now() - due.getTime();
  return Math.max(0, Math.floor(diffMs / 86_400_000));
}

function outstandingCount(lines: readonly HireLineSummary[]): number {
  return lines.reduce(
    (sum, line) => sum + (line.qty_out - line.qty_returned - line.qty_lost - line.qty_damaged),
    0,
  );
}

function statusBadge(row: HireAgreementRow): {
  label: string;
  variant: "secondary" | "success" | "destructive" | "warning" | "info";
} {
  if (row.status === "written_off") return { label: "Written off", variant: "secondary" };
  if (row.status === "returned") return { label: "Returned", variant: "success" };
  if (daysOverdue(row.due_date, row.status) > 0)
    return { label: "Overdue", variant: "destructive" };
  if (row.status === "partially_returned")
    return { label: "Partially returned", variant: "warning" };
  return { label: "Active", variant: "info" };
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
  });
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function HiresPage() {
  const [statusFilter, setStatusFilter] = useState<"all" | HireStatus>("overdue");
  const [institutionId, setInstitutionId] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [page, setPage] = useState(0);

  // A page number is only meaningful against the filter that produced it —
  // staying on page 4 of a new, shorter result shows an empty table.
  useEffect(() => {
    setPage(0);
  }, [statusFilter, institutionId, dueFrom, dueTo]);

  const institutions = useQuery({
    queryKey: ["institutions", "options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institutions")
        .select("id, name")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data as InstitutionOption[];
    },
  });

  /** One definition of "which agreements match", used by both the paged table
   * and the call-sheet export — they must never drift apart. */
  const buildAgreementsQuery = useCallback(() => {
    let query = supabase
      .from("hire_agreements")
      .select(
        "id, hire_start, due_date, ceremony_date, status, institution_id, customers(full_name, phone), institutions(name), hire_lines(qty_out, qty_returned, qty_lost, qty_damaged)",
        // "all" with no due-date range matches every agreement ever written.
        { count: "exact" },
      )
      .order("due_date", { ascending: true });

    if (statusFilter === "overdue") {
      query = query.lt("due_date", todayIso()).not("status", "in", "(returned,written_off)");
    } else if (statusFilter !== "all") {
      query = query.eq("status", statusFilter);
    }
    if (institutionId) query = query.eq("institution_id", institutionId);
    if (dueFrom) query = query.gte("due_date", dueFrom);
    if (dueTo) query = query.lte("due_date", dueTo);
    return query;
  }, [statusFilter, institutionId, dueFrom, dueTo]);

  const agreements = useQuery({
    queryKey: ["hire_agreements", statusFilter, institutionId, dueFrom, dueTo, page],
    queryFn: () =>
      fetchPaged<HireAgreementRow>(buildAgreementsQuery(), { page, pageSize: PAGE_SIZE }),
  });

  const balances = useQuery({
    queryKey: ["deposit_balances"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("deposit_balances")
        .select("hire_agreement_id, balance_cents");
      if (error) throw error;
      return data as { hire_agreement_id: string; balance_cents: number }[];
    },
  });

  const balanceByAgreement = useMemo(
    () => new Map((balances.data ?? []).map((row) => [row.hire_agreement_id, row.balance_cents])),
    [balances.data],
  );

  const isCallSheet = statusFilter === "overdue";

  /** Deliberately re-queries every match rather than exporting the visible
   * page: this is the list someone works down to phone overdue graduates, and
   * a call sheet missing page 2 means those customers never get called. */
  async function handleExportCsv() {
    const all = await fetchPaged<HireAgreementRow>(buildAgreementsQuery(), {
      pageSize: GUARD_LIMIT,
    });
    const csvRows = all.rows.map((row) => ({
      Customer: row.customers?.full_name ?? "",
      Phone: row.customers?.phone ?? "",
      Institution: row.institutions?.name ?? "",
      "Due date": row.due_date,
      "Days overdue": daysOverdue(row.due_date, row.status),
      "Items outstanding": outstandingCount(row.hire_lines),
      "Deposit held": formatZar(balanceByAgreement.get(row.id) ?? 0),
    }));
    downloadCsv(`overdue-call-sheet-${todayIso()}.csv`, csvRows);
  }

  return (
    <div>
      <PageHeader
        title="Hires"
        description="Every hire agreement, filterable by status, due date and institution — overdue hires and deposits held live here."
        actions={
          isCallSheet && agreements.isSuccess && agreements.data.rows.length > 0 ? (
            <div className="no-print flex gap-sm">
              <Button variant="outline" onClick={() => void handleExportCsv()}>
                Export CSV
              </Button>
              <Button variant="outline" onClick={() => window.print()}>
                Print call sheet
              </Button>
            </div>
          ) : undefined
        }
      />

      <Card className="no-print mb-lg flex flex-wrap items-end gap-md p-md">
        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="status"
          >
            Status
          </label>
          <Select
            value={statusFilter}
            onValueChange={(value) => setStatusFilter(value as "all" | HireStatus)}
          >
            <SelectTrigger id="status" className="mt-xs w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="institution"
          >
            Institution
          </label>
          <Select
            value={institutionId || "__all"}
            onValueChange={(value) => setInstitutionId(value === "__all" ? "" : value)}
          >
            <SelectTrigger id="institution" className="mt-xs w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all">All institutions</SelectItem>
              {(institutions.data ?? []).map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="dueFrom"
          >
            Due from
          </label>
          <Input
            id="dueFrom"
            type="date"
            value={dueFrom}
            onChange={(e) => setDueFrom(e.target.value)}
            className="mt-xs"
          />
        </div>

        <div>
          <label
            className="block text-xs font-medium uppercase text-muted-foreground"
            htmlFor="dueTo"
          >
            Due to
          </label>
          <Input
            id="dueTo"
            type="date"
            value={dueTo}
            onChange={(e) => setDueTo(e.target.value)}
            className="mt-xs"
          />
        </div>
      </Card>

      {agreements.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {agreements.isError && (
        <p className="text-sm text-danger-fg">
          {errorMessage(agreements.error, "Failed to load hire agreements")}
        </p>
      )}

      {agreements.isSuccess && agreements.data.rows.length === 0 && (
        <EmptyState
          title="No hires match these filters"
          description="Nothing is seeded here — this list only ever shows real hire agreements rung up at the counter. Try a wider date range or a different status."
        />
      )}

      {agreements.isSuccess && agreements.data.rows.length > 0 && (
        <>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-md py-sm">Customer</th>
                  <th className="px-md py-sm">Institution</th>
                  <th className="px-md py-sm">Due date</th>
                  <th className="px-md py-sm text-right">Days overdue</th>
                  <th className="px-md py-sm text-right">Items out</th>
                  <th className="px-md py-sm text-right">Deposit held</th>
                  <th className="px-md py-sm">Status</th>
                </tr>
              </thead>
              <tbody>
                {agreements.data.rows.map((row) => {
                  const badge = statusBadge(row);
                  const overdue = daysOverdue(row.due_date, row.status);
                  return (
                    <tr key={row.id} className="border-t border-border">
                      <td className="px-md py-sm">
                        <Link
                          to="/hires/$agreementId"
                          params={{ agreementId: row.id }}
                          className="text-primary hover:underline"
                        >
                          {row.customers?.full_name ?? "Unknown customer"}
                        </Link>
                        <p className="text-xs text-muted-foreground">{row.customers?.phone}</p>
                      </td>
                      <td className="px-md py-sm text-muted-foreground">
                        {row.institutions?.name ?? "—"}
                      </td>
                      <td className="px-md py-sm text-muted-foreground">
                        {formatDate(row.due_date)}
                      </td>
                      <td
                        className={
                          "px-md py-sm text-right tabular-nums " +
                          (overdue > 0 ? "font-medium text-danger-fg" : "text-muted-foreground")
                        }
                      >
                        {overdue > 0 ? overdue : "—"}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums text-foreground">
                        {outstandingCount(row.hire_lines)}
                      </td>
                      <td className="px-md py-sm text-right tabular-nums text-foreground">
                        {formatZar(balanceByAgreement.get(row.id) ?? 0)}
                      </td>
                      <td className="px-md py-sm">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <Pagination result={agreements.data} onPageChange={setPage} noun="hire agreements" />
        </>
      )}
    </div>
  );
}
