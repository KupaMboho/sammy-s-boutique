import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Modal } from "./Modal";
import { EmptyState } from "./EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

interface BankAccountRow {
  id: string;
  bank_name: string;
  account_name: string;
  account_number: string;
  branch_code: string;
  account_type: string | null;
  sort_order: number;
}

interface Draft {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branchCode: string;
  accountType: string;
}

const EMPTY: Draft = { bankName: "", accountName: "", accountNumber: "", branchCode: "", accountType: "" };

/**
 * The accounts a branch takes payment into.
 *
 * These print on quotations and invoices — the documents that ask a customer
 * for money — and on nothing else. A receipt is proof money arrived, so an
 * account number there is noise.
 *
 * A branch can hold more than one: Florida banks with both Nedbank and
 * Capitec. They print in the order shown here, so the first is the one most
 * customers will use.
 */
export function BankAccountsModal({
  storeId,
  branchName,
  onClose,
}: {
  readonly storeId: string;
  readonly branchName: string;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);

  const accounts = useQuery({
    queryKey: ["bank-accounts", storeId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bank_accounts")
        .select("id, bank_name, account_name, account_number, branch_code, account_type, sort_order")
        .eq("store_id", storeId)
        .eq("is_active", true)
        .order("sort_order")
        .order("created_at");
      if (error) throw error;
      return data as BankAccountRow[];
    },
  });

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ["bank-accounts"] });
    // The branch list shows "cannot say where to pay" until one exists.
    void queryClient.invalidateQueries({ queryKey: ["branch-readiness"] });
  }

  const add = useMutation({
    mutationFn: async (values: Draft) => {
      const { error } = await supabase.from("bank_accounts").insert({
        store_id: storeId,
        bank_name: values.bankName.trim(),
        account_name: values.accountName.trim(),
        account_number: values.accountNumber.trim(),
        branch_code: values.branchCode.trim(),
        // Blank means the branch did not state one. Stored as null rather than
        // an empty string so the document prints nothing instead of a blank row.
        account_type: values.accountType.trim() === "" ? null : values.accountType.trim(),
        sort_order: accounts.data?.length ?? 0,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setDraft(EMPTY);
      invalidate();
    },
  });

  const retire = useMutation({
    mutationFn: async (id: string) => {
      // Retired, not deleted. A quotation issued last month named this account,
      // and the row still explains a payment that already landed.
      const { error } = await supabase
        .from("bank_accounts")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  function submit() {
    const required: [keyof Draft, string][] = [
      ["bankName", "bank"],
      ["accountName", "account name"],
      ["accountNumber", "account number"],
      ["branchCode", "branch code"],
    ];
    const missing = required.filter(([key]) => draft[key].trim() === "").map(([, label]) => label);
    if (missing.length > 0) {
      setFormError(`Still needed: ${missing.join(", ")}.`);
      return;
    }
    setFormError(null);
    add.mutate(draft);
  }

  const set = (key: keyof Draft) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setDraft((previous) => ({ ...previous, [key]: event.target.value }));

  const field = (key: keyof Draft, label: string, placeholder: string, note?: string) => (
    <div>
      <label className="block text-sm font-medium text-foreground" htmlFor={`bank-${key}`}>
        {label}
      </label>
      <Input
        id={`bank-${key}`}
        className="mt-xs"
        placeholder={placeholder}
        value={draft[key]}
        onChange={set(key)}
      />
      {note !== undefined && <p className="mt-xs text-xs text-muted-foreground">{note}</p>}
    </div>
  );

  return (
    <Modal title={`Banking details — ${branchName}`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Printed on this branch&rsquo;s quotations and invoices, in the order below. Not printed on receipts,
        which are proof that money already arrived.
      </p>

      {accounts.isPending && <p className="mt-md text-sm text-muted-foreground">Loading...</p>}
      {accounts.isError && (
        <p className="mt-md text-sm text-danger-fg">
          {errorMessage(accounts.error, "Could not load banking details")}
        </p>
      )}

      {accounts.isSuccess && accounts.data.length === 0 && (
        <div className="mt-md">
          <EmptyState
            title="No banking details yet"
            description="Quotations and invoices from this branch currently tell the customer to phone for payment details."
          />
        </div>
      )}

      {accounts.isSuccess && accounts.data.length > 0 && (
        <ul className="mt-md space-y-sm">
          {accounts.data.map((account) => (
            <li
              key={account.id}
              className="flex flex-wrap items-start justify-between gap-sm rounded-md border border-border p-sm"
            >
              <div className="min-w-0 text-sm">
                <p className="font-medium text-foreground">{account.bank_name}</p>
                <p className="text-muted-foreground">{account.account_name}</p>
                <p className="text-muted-foreground">
                  {account.account_number} · Branch {account.branch_code}
                  {account.account_type !== null && ` · ${account.account_type}`}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={retire.isPending}
                onClick={() => retire.mutate(account.id)}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      {retire.isError && (
        <p className="mt-sm text-sm text-danger-fg">
          {errorMessage(retire.error, "Could not remove that account")}
        </p>
      )}

      <div className="mt-lg space-y-md border-t border-border pt-md">
        <p className="text-sm font-medium text-foreground">Add an account</p>
        {field("bankName", "Bank", "Nedbank")}
        {field("accountName", "Account name", "EBC HOLDINGS (PTY) LTD")}
        {field("accountNumber", "Account number", "1149939230")}
        {field("branchCode", "Branch code", "12340500")}
        {field(
          "accountType",
          "Type",
          "Cheque",
          "Optional. Left blank, the document says nothing rather than guessing.",
        )}

        {formError !== null && <p className="text-sm text-danger-fg">{formError}</p>}
        {add.isError && (
          <p className="text-sm text-danger-fg">{errorMessage(add.error, "Could not add that account")}</p>
        )}

        <Button disabled={add.isPending} onClick={submit}>
          {add.isPending ? "Adding..." : "Add account"}
        </Button>
      </div>
    </Modal>
  );
}
