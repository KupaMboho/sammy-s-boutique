import type { SaleStatus } from "@sammys/core";
import type { Db } from "../db/port";

export interface SaleListItem {
  readonly id: string;
  readonly receiptNo: string;
  readonly soldAt: string;
  readonly status: SaleStatus;
  readonly kind: "sale" | "layby" | "credit";
  readonly totalCents: number;
  readonly itemCount: number;
  readonly customerName: string | null;
  /** Net of refunds and voids. */
  readonly netPaidCents: number;
}

/** Most recent first. Small business, small data: the last 200 is plenty for a list. */
export async function listSales(db: Db, limit = 200): Promise<SaleListItem[]> {
  const rows = await db.all<{
    id: string;
    receipt_no: string;
    sold_at: string;
    status: SaleStatus;
    kind: "sale" | "layby" | "credit";
    total_cents: number;
    item_count: number;
    customer_name: string | null;
    net_paid: number;
  }>(
    `select s.id, s.receipt_no, s.sold_at, s.status, s.kind, s.total_cents, c.name as customer_name,
            coalesce((select sum(l.qty) from sale_lines l where l.sale_id = s.id and l.deleted_at is null), 0) as item_count,
            coalesce((select sum(p.amount_cents) from payments p where p.sale_id = s.id and p.deleted_at is null), 0) as net_paid
     from sales s left join customers c on c.id = s.customer_id
     where s.deleted_at is null
     order by s.sold_at desc, s.id desc
     limit $limit`,
    { $limit: limit },
  );
  return rows.map((r) => ({
    id: r.id,
    receiptNo: r.receipt_no,
    soldAt: r.sold_at,
    status: r.status,
    kind: r.kind,
    totalCents: r.total_cents,
    itemCount: r.item_count,
    customerName: r.customer_name,
    netPaidCents: r.net_paid,
  }));
}
