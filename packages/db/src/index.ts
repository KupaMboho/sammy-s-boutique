/**
 * Generated Supabase types plus the narrow aliases the apps actually reach for.
 *
 * `database.types.ts` is generated — never hand-edit it. Regenerate with
 * `pnpm --filter @sammys/db generate` after every migration.
 */

export type { Database, Json } from "./generated/database.types";

import type { Database } from "./generated/database.types";

type PublicSchema = Database["public"];

export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];

/**
 * The database's own enums, rather than a hand-written copy of them.
 *
 * Both apps had their own `type OrderType = "custom_manufacture" | ...` and
 * both went stale the moment lay_buy was added — the portal could not name a
 * lay-buy because its private copy had never heard of one. Derived here, a new
 * value is a compile error at every place that switches on it, which is what
 * you want: the exhaustive maps stop compiling until somebody labels it.
 */
// Taken from the column rather than from Enums: these enums live in the `ebc`
// schema, so the generated public.Enums is empty, but the generated Row type
// carries the union inline and is regenerated with the database.
export type OrderType = NonNullable<Tables<"orders">["type"]>;
export type OrderStatus = NonNullable<Tables<"orders">["status"]>;
export type Insert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type Update<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];

// Catalogue
export type Product = Tables<"products">;
export type ProductVariant = Tables<"product_variants">;
export type Category = Tables<"categories">;
export type Institution = Tables<"institutions">;
export type Customer = Tables<"customers">;

// Inventory
export type StockMovement = Tables<"stock_movements">;
export type StockLevel = Tables<"stock_levels">;

// Sales
export type Transaction = Tables<"transactions">;
export type TransactionLine = Tables<"transaction_lines">;
export type Payment = Tables<"payments">;
export type Shift = Tables<"shifts">;
export type CashMovement = Tables<"cash_movements">;

// Hire
export type HireAgreement = Tables<"hire_agreements">;
export type HireLine = Tables<"hire_lines">;
export type HireReturn = Tables<"hire_returns">;
export type DepositLedgerRow = Tables<"deposit_ledger">;
export type HirePolicyRow = Tables<"hire_policies">;
export type DamageFeeTierRow = Tables<"damage_fee_tiers">;

// Reservations & orders
export type Reservation = Tables<"reservations">;
export type Order = Tables<"orders">;
export type Delivery = Tables<"deliveries">;

// Derived views
export type DepositBalance = Views<"deposit_balances">;
export type TransactionState = Views<"transaction_state">;
