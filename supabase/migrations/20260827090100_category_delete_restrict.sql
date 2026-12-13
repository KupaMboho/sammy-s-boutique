-- EBC Gowns POS — make products.category_id consistent with every other FK in this
-- schema: ON DELETE RESTRICT, not SET NULL.
--
-- Every other reference to a catalogue row (product_variants -> products,
-- stock_movements/transaction_lines/... -> product_variants) uses RESTRICT, which is
-- what makes the app's "try a real delete, fall back to deactivate on conflict"
-- pattern work uniformly: the database is the single source of truth for "is this
-- safe to remove," not app-level pre-checks that could drift from the real
-- constraints. SET NULL here was the odd one out — deleting a category with
-- products under it would have silently detached them from their category rather
-- than protecting the category (or the products) from an accidental delete.

alter table public.products
  drop constraint products_category_id_fkey,
  add constraint products_category_id_fkey
    foreign key (category_id) references public.categories(id) on delete restrict;
