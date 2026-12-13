/**
 * SQL for stock on hand and lay-by reservations, so every query agrees with
 * core `stockOnHand` / `stockReserved` (ADR-016). Lay-by reservation movements
 * change what is available, never what is on hand.
 *
 * `productId` is a SQL expression (a column like `p.id`, or a parameter like
 * `$id`), never user text.
 */
const RESERVATIONS = "('layby_reserve','layby_release')";

export function onHandSql(productId: string): string {
  return `coalesce((select sum(m.qty) from stock_movements m
    where m.product_id = ${productId} and m.deleted_at is null
      and m.type not in ${RESERVATIONS}), 0)`;
}

export function reservedSql(productId: string): string {
  return `coalesce((select -sum(m.qty) from stock_movements m
    where m.product_id = ${productId} and m.deleted_at is null
      and m.type in ${RESERVATIONS}), 0)`;
}
