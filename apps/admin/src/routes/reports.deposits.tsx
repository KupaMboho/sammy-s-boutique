import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { formatZar } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { ReportTabs } from "../components/ReportTabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { downloadCsv } from "../lib/downloadCsv";
import { supabase } from "../lib/supabase";
import { useExplicitBranchId } from "../lib/useActiveStore";
import {
  sastDateOnly,
  sastRangeBounds,
  startOfMonthSast,
  startOfWeekSast,
  startOfYearSast,
} from "../lib/sastDate";

export const Route = createFileRoute("/reports/deposits")({
  component: DepositsReportPage,
});

type DepositEvent = "held" | "refunded" | "forfeited" | "applied_to_fee";

const EVENT_LABEL: Record<DepositEvent, string> = {
  held: "Held",
  refunded: "Refunded",
  forfeited: "Forfeited — income",
  applied_to_fee: "Applied to fee",
};

interface BalanceRow {
  hire_agreement_id: string;
  balance_cents: number;
}

interface AgreementRow {
  id: string;
  due_date: string;
  customers: { full_name: string; phone: string } | null;
}

function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-ZA", {
    timeZone: "Africa/Johannesburg",
  });
}

function DepositsReportPage() {
  // A deposit is money one shop is holding for one customer. Unscoped, this
  // page totalled every branch's liability under whichever branch the top bar
  // named. `null` is the owner's "All branches", where the group total is the
  // figure meant. RLS keeps a manager to their own shop regardless.
  const storeId = useExplicitBranchId();
  const today = sastDateOnly();
  const [fromDate, setFromDate] = useState(startOfMonthSast());
  const [toDate, setToDate] = useState(today);
  const { startIso, endIso } = sastRangeBounds(fromDate, toDate);

  const balances = useQuery({
    queryKey: ["reports", "deposits", "balances", storeId],
    queryFn: async () => {
      let query = supabase.from("deposit_balances").select("hire_agreement_id, balance_cents");
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as BalanceRow[];
    },
  });

  const agreements = useQuery({
    queryKey: ["reports", "deposits", "agreements", storeId],
    queryFn: async () => {
      let query = supabase
        .from("hire_agreements")
        .select("id, due_date, customers(full_name, phone)");
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as AgreementRow[];
    },
    enabled: balances.isSuccess,
  });

  const movement = useQuery({
    queryKey: ["reports", "deposits", "movement", startIso, endIso, storeId],
    queryFn: async () => {
      let query = supabase
        .from("deposit_ledger")
        .select("event, amount_cents")
        .gte("occurred_at", startIso)
        .lt("occurred_at", endIso);
      if (storeId !== null) query = query.eq("store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as { event: DepositEvent; amount_cents: number }[];
    },
  });

  const heldRows = useMemo(() => {
    const agreementById = new Map((agreements.data ?? []).map((a) => [a.id, a]));
    return (balances.data ?? [])
      .filter((b) => b.balance_cents > 0)
      .map((b) => ({ balance: b, agreement: agreementById.get(b.hire_agreement_id) ?? null }))
      .filter(
        (row): row is { balance: BalanceRow; agreement: AgreementRow } => row.agreement !== null,
      )
      .sort((a, b) => a.agreement.due_date.localeCompare(b.agreement.due_date));
  }, [balances.data, agreements.data]);

  const totalHeldCents = heldRows.reduce((sum, row) => sum + row.balance.balance_cents, 0);

  const movementTotals = useMemo(() => {
    const totals: Record<DepositEvent, number> = {
      held: 0,
      refunded: 0,
      forfeited: 0,
      applied_to_fee: 0,
    };
    for (const row of movement.data ?? []) totals[row.event] += row.amount_cents;
    return totals;
  }, [movement.data]);

  function handleExportCsv() {
    const csvRows = heldRows.map((row) => ({
      Customer: row.agreement.customers?.full_name ?? "",
      Phone: row.agreement.customers?.phone ?? "",
      "Due date": row.agreement.due_date,
      "Deposit held (R)": (row.balance.balance_cents / 100).toFixed(2),
    }));
    downloadCsv(`deposits-held-${today}.csv`, csvRows);
  }

  const loading = balances.isPending || agreements.isPending || movement.isPending;
  const anyError = balances.isError || agreements.isError || movement.isError;

  return (
    <div>
      <ReportTabs active="deposits" />
      <PageHeader
        title="Deposit liability report"
        description="Deposits held, refunded and forfeited are three distinct figures — only forfeited is income (CLAUDE.md)."
        actions={
          <div className="no-print flex gap-sm">
            <Button variant="outline" onClick={handleExportCsv}>
              Export CSV
            </Button>
            <Button variant="outline" onClick={() => window.print()}>
              Print / Save as PDF
            </Button>
          </div>
        }
      />

      {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {anyError && (
        <p className="text-sm text-danger-fg">
          Could not load one or more figures. Check your connection and reload.
        </p>
      )}

      {!loading && !anyError && (
        <>
          <Card className="p-lg">
            <p className="text-xs uppercase text-muted-foreground">
              Currently held (liability, right now)
            </p>
            <p className="mt-xs text-3xl font-bold text-foreground">{formatZar(totalHeldCents)}</p>
            <p className="mt-xs text-sm text-muted-foreground">
              Across {heldRows.length} agreement{heldRows.length === 1 ? "" : "s"}
            </p>
          </Card>

          <Card className="no-print mt-xl mb-md flex flex-wrap items-end gap-md p-md">
            <div className="flex gap-xs">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(today);
                  setToDate(today);
                }}
              >
                Today
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfWeekSast());
                  setToDate(today);
                }}
              >
                This week
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfMonthSast());
                  setToDate(today);
                }}
              >
                This month
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFromDate(startOfYearSast());
                  setToDate(today);
                }}
              >
                This year
              </Button>
            </div>
            <div>
              <label
                className="block text-xs font-medium uppercase text-muted-foreground"
                htmlFor="fromDate"
              >
                From
              </label>
              <Input
                id="fromDate"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-xs"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium uppercase text-muted-foreground"
                htmlFor="toDate"
              >
                To
              </label>
              <Input
                id="toDate"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-xs"
              />
            </div>
          </Card>

          <div className="grid grid-cols-2 gap-md sm:grid-cols-4">
            {(Object.keys(EVENT_LABEL) as DepositEvent[]).map((event) => (
              <Card key={event} className="p-lg">
                <p className="text-xs uppercase text-muted-foreground">{EVENT_LABEL[event]}</p>
                <p className="mt-xs text-xl font-bold text-foreground">
                  {formatZar(movementTotals[event])}
                </p>
              </Card>
            ))}
          </div>

          <div className="mt-xl">
            <h2 className="mb-sm text-sm font-semibold text-foreground">
              Agreements with a deposit still held
            </h2>
            {heldRows.length === 0 ? (
              <EmptyState
                title="No deposits currently held"
                description="Every agreement's deposit has been refunded, forfeited or applied to a fee."
              />
            ) : (
              <Card className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-muted text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-md py-sm">Customer</th>
                      <th className="px-md py-sm">Due date</th>
                      <th className="px-md py-sm text-right">Deposit held</th>
                    </tr>
                  </thead>
                  <tbody>
                    {heldRows.map((row) => (
                      <tr key={row.balance.hire_agreement_id} className="border-t border-border">
                        <td className="px-md py-sm">
                          <p className="text-foreground">
                            {row.agreement.customers?.full_name ?? "Unknown customer"}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {row.agreement.customers?.phone}
                          </p>
                        </td>
                        <td className="px-md py-sm text-muted-foreground">
                          {formatDate(row.agreement.due_date)}
                        </td>
                        <td className="px-md py-sm text-right tabular-nums font-medium text-foreground">
                          {formatZar(row.balance.balance_cents)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </div>
        </>
      )}
    </div>
  );
}
