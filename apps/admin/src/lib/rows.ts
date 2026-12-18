/**
 * The device-shaped rows the pages read (fromRemoteRow output). Columns are the
 * database's own names; flags are 0/1; timestamps ISO-8601 UTC text.
 */

import type { MovementType, PaymentMethod, Role, SaleKind, SaleStatus } from "@sammys/core";

interface Shared {
  readonly id: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
  readonly device_id: string;
  readonly staff_id?: string | null;
}

export interface Settings extends Shared {
  readonly business_name: string;
  readonly tagline: string;
  readonly receipt_footer: string | null;
  readonly phone: string | null;
  readonly default_zar_per_usd_e4: number;
  readonly low_stock_default: number;
}

export interface FxRate extends Shared {
  readonly effective_date: string;
  readonly zar_per_usd_e4: number;
  readonly note: string | null;
}

export interface Category extends Shared {
  readonly key: string;
  readonly name: string;
  readonly sort_order: number;
}

export interface Product extends Shared {
  readonly category_id: string | null;
  readonly name: string;
  readonly brand_code: string | null;
  readonly variant: string | null;
  readonly sell_price_usd_cents: number | null;
  readonly list_cost_zar_cents: number | null;
  readonly pack_size: number;
  readonly reorder_level: number | null;
  readonly is_active: number;
  readonly needs_review: number;
  readonly review_note: string | null;
  /** The product picture (ADR-021); older servers do not send it. */
  readonly image_id?: string | null;
}

export interface PriceRule extends Shared {
  readonly product_id: string;
  readonly buy_qty: number;
  readonly bundle_price_usd_cents: number;
  readonly is_active: number;
}

export interface Supplier extends Shared {
  readonly name: string;
}

export interface Customer extends Shared {
  readonly name: string;
  readonly phone: string | null;
  readonly business_name: string | null;
  readonly notes: string | null;
}

export interface Purchase extends Shared {
  readonly supplier_id: string | null;
  readonly purchased_on: string;
  readonly currency: "ZAR" | "USD";
  readonly zar_per_usd_e4: number;
  readonly goods_total_zar_cents: number;
  readonly extra_costs_zar_cents: number;
  readonly status: "draft" | "received" | "voided";
  readonly void_reason: string | null;
  readonly note: string | null;
}

export interface PurchaseLine extends Shared {
  readonly purchase_id: string;
  readonly product_id: string;
  readonly packs: number;
  readonly pack_size: number;
  readonly loose_units: number;
  readonly units: number;
  readonly unit_cost_zar_cents: number;
  readonly allocated_extra_zar_cents: number;
  readonly landed_unit_cost_usd_cents: number;
}

export interface Sale extends Shared {
  readonly receipt_no: string;
  readonly sold_at: string;
  readonly customer_id: string | null;
  readonly location_note: string | null;
  readonly kind: SaleKind;
  readonly status: SaleStatus;
  readonly subtotal_cents: number;
  readonly line_discount_cents: number;
  readonly cart_discount_cents: number;
  readonly total_cents: number;
  readonly due_date: string | null;
  readonly void_reason: string | null;
  readonly closed_at: string | null;
}

export interface SaleLine extends Shared {
  readonly sale_id: string;
  readonly product_id: string;
  readonly product_name: string;
  readonly qty: number;
  readonly unit_price_usd_cents: number;
  readonly unit_cost_usd_cents: number;
  readonly multibuy_discount_cents: number;
  readonly line_discount_cents: number;
  readonly line_total_cents: number;
  readonly cost_source: "average" | "list_estimate" | "unknown";
}

export interface Payment extends Shared {
  readonly sale_id: string;
  readonly paid_at: string;
  readonly method: PaymentMethod;
  readonly amount_cents: number;
  readonly reference: string | null;
  readonly kind: "payment" | "deposit" | "refund";
}

export interface Refund extends Shared {
  readonly sale_id: string;
  readonly refunded_at: string;
  readonly reason: string;
  readonly amount_cents: number;
  readonly restock: number;
}

export interface Movement extends Shared {
  readonly product_id: string;
  readonly occurred_at: string;
  readonly qty: number;
  readonly type: MovementType;
  readonly unit_cost_usd_cents: number | null;
  readonly ref_table: string | null;
  readonly ref_id: string | null;
  readonly reason: string | null;
}

export interface Expense extends Shared {
  readonly spent_on: string;
  readonly category: string;
  readonly amount_usd_cents: number;
  readonly method: string | null;
  readonly note: string | null;
}

export interface Staff extends Shared {
  readonly name: string;
  readonly role: Role;
  readonly email: string | null;
  readonly user_id: string | null;
  readonly is_active: number;
}

export const isLive = <T extends { readonly deleted_at: string | null }>(row: T) =>
  row.deleted_at === null;

export const productName = (p: Pick<Product, "name" | "variant">) =>
  p.variant ? `${p.name} (${p.variant})` : p.name;
