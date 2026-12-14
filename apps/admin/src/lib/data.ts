import type { BusinessRows } from "@sammys/core";
import { type SyncTable, fromRemoteRow } from "@sammys/sync";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./auth";
import { supabase } from "./supabase";
import { type PushResult, type WebMutation, WriteError, firstFailure, writeContext } from "./write";

const PAGE = 1000;

/**
 * Every row of a table the signed-in person may read, in the device's shape
 * (0/1 flags, ISO-8601 UTC text). Row-level security decides what comes back: a
 * supervisor asking for expenses simply gets none. Soft-deleted rows are kept so
 * the report code can apply the same filters the phone does.
 */
export async function fetchTable<T>(table: SyncTable): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not load ${table.replace("_", " ")}: ${error.message}`);
    for (const row of data ?? []) out.push(fromRemoteRow(table, row) as T);
    if (!data || data.length < PAGE) return out;
  }
}

/** One table, cached and shared between pages. */
export function useTable<T>(table: SyncTable, enabled = true) {
  return useQuery({ queryKey: ["table", table], queryFn: () => fetchTable<T>(table), enabled });
}

const BUSINESS_TABLES = {
  sales: "sales",
  saleLines: "sale_lines",
  payments: "payments",
  refunds: "refunds",
  refundLines: "refund_lines",
  expenses: "expenses",
  movements: "stock_movements",
  products: "products",
  categories: "categories",
  customers: "customers",
} as const satisfies Record<keyof BusinessRows, SyncTable>;

/** Everything the reports need, from the shared cache. */
export function useBusinessRows(): {
  readonly rows: BusinessRows | null;
  readonly isLoading: boolean;
  readonly error: Error | null;
} {
  const sales = useTable<BusinessRows["sales"][number]>(BUSINESS_TABLES.sales);
  const saleLines = useTable<BusinessRows["saleLines"][number]>(BUSINESS_TABLES.saleLines);
  const payments = useTable<BusinessRows["payments"][number]>(BUSINESS_TABLES.payments);
  const refunds = useTable<BusinessRows["refunds"][number]>(BUSINESS_TABLES.refunds);
  const refundLines = useTable<BusinessRows["refundLines"][number]>(BUSINESS_TABLES.refundLines);
  const expenses = useTable<BusinessRows["expenses"][number]>(BUSINESS_TABLES.expenses);
  const movements = useTable<BusinessRows["movements"][number]>(BUSINESS_TABLES.movements);
  const products = useTable<BusinessRows["products"][number]>(BUSINESS_TABLES.products);
  const categories = useTable<BusinessRows["categories"][number]>(BUSINESS_TABLES.categories);
  const customers = useTable<BusinessRows["customers"][number]>(BUSINESS_TABLES.customers);
  const all = [
    sales,
    saleLines,
    payments,
    refunds,
    refundLines,
    expenses,
    movements,
    products,
    categories,
    customers,
  ];
  const error = all.find((q) => q.error)?.error ?? null;
  if (
    !sales.data ||
    !saleLines.data ||
    !payments.data ||
    !refunds.data ||
    !refundLines.data ||
    !expenses.data ||
    !movements.data ||
    !products.data ||
    !categories.data ||
    !customers.data
  ) {
    return { rows: null, isLoading: !error, error };
  }
  return {
    rows: {
      sales: sales.data,
      saleLines: saleLines.data,
      payments: payments.data,
      refunds: refunds.data,
      refundLines: refundLines.data,
      expenses: expenses.data,
      movements: movements.data,
      products: products.data,
      categories: categories.data,
      customers: customers.data,
    },
    isLoading: false,
    error,
  };
}

/** Sends changes through the same door the phone uses (sync_push), so the same rules apply. */
export async function pushMutations(mutations: readonly WebMutation[]): Promise<void> {
  if (mutations.length === 0) return;
  const { data, error } = await supabase.rpc("sync_push", { mutations });
  if (error) throw new WriteError(error.message);
  const failure = firstFailure(mutations, (data ?? []) as PushResult[]);
  if (failure) throw new WriteError(failure);
}

/**
 * A save action: `build` turns the form into changes with one clock reading;
 * afterwards the tables it touched reload.
 */
export function useSave<Input>(build: (input: Input, ctx: ReturnType<typeof writeContext>) => WebMutation[]) {
  const { membership } = useAuth();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (input: Input) => {
      if (!membership) throw new WriteError("Sign in again.");
      const mutations = build(input, writeContext(membership));
      await pushMutations(mutations);
      return [...new Set(mutations.map((m) => m.table))];
    },
    onSuccess: async (tables) => {
      await Promise.all(
        tables.map((t) => client.invalidateQueries({ queryKey: ["table", t] })),
      );
    },
  });
}
