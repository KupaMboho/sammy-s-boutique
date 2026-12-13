-- ---------------------------------------------------------------------------
-- A charge for something the catalogue does not sell.
--
-- Alterations, a courier top-up, a replacement tassel that is not stocked —
-- real money a shop takes that has no variant behind it. Until now the only way
-- to ring one up was to pick an unrelated product and override its price, which
-- reports that money as a sale of a gown that never left the shelf.
--
-- `fee` is the existing line type for a charge with no variant (late, damage,
-- loss, delivery all use it), and `txn_lines_variant_ck` already permits a null
-- variant_id for it. This adds the missing kind rather than a new mechanism.
--
-- Deliberately NOT a way to hand money back. `txn_lines_price_ck` forbids a
-- negative unit price, which is the schema saying that money leaving the
-- business is a refund with a reason and an approver, not a line item. An
-- exchange that owes the customer money goes through the refund path.
-- ---------------------------------------------------------------------------

alter type ebc.fee_kind add value if not exists 'other';
