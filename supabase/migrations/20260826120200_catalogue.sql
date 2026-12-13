-- EBC Gowns POS — catalogue: categories, institutions, products, variants, price lists.
-- No products or categories are created here. The real EBC catalogue (OQ8) is entered
-- through the admin portal or Phase 2's CSV import (CLAUDE.md rule 1).

create table public.categories (
  id          uuid primary key default ebc.uuid_v7(),
  store_id    uuid not null references public.stores(id) on delete restrict,
  name        text not null,
  parent_id   uuid references public.categories(id) on delete set null,
  sort_order  integer not null default 0,
  is_active   boolean     not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint categories_name_uq check (length(btrim(name)) > 0)
);
select ebc.apply_store_rls('categories');
create trigger categories_touch before update on public.categories
  for each row execute function ebc.touch_updated_at();
create unique index categories_name_idx on public.categories (store_id, lower(name));

-- Institutions are a first-class table, not a text field: bulk pricing, invoice-on-
-- account and statement generation all key off them (OQ14).
create table public.institutions (
  id                   uuid primary key default ebc.uuid_v7(),
  store_id             uuid not null references public.stores(id) on delete restrict,
  name                 text not null,
  contact_name         text,
  contact_phone        text,
  contact_email        text,
  billing_address      text,
  vat_number           text,
  payment_terms_days   integer not null default 30,   -- OQ14: 30 days, no credit limit
  is_active            boolean     not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint institutions_terms_ck check (payment_terms_days >= 0)
);
select ebc.apply_store_rls('institutions');
create trigger institutions_touch before update on public.institutions
  for each row execute function ebc.touch_updated_at();
create unique index institutions_name_idx on public.institutions (store_id, lower(name));

-- B4: everything can be both hired and sold; admin can restrict per product.
create table public.products (
  id           uuid primary key default ebc.uuid_v7(),
  store_id     uuid not null references public.stores(id) on delete restrict,
  category_id  uuid references public.categories(id) on delete set null,
  name         text not null,
  description  text,
  is_sellable  boolean not null default true,
  is_hireable  boolean not null default true,
  tax_class    ebc.tax_class not null default 'standard',
  image_path   text,
  is_pinned    boolean not null default false,  -- favourites first on the sell screen (§7.1)
  sort_order   integer not null default 0,
  is_active    boolean     not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint products_name_ck check (length(btrim(name)) > 0),
  constraint products_usable_ck check (is_sellable or is_hireable)
);
select ebc.apply_store_rls('products');
create trigger products_touch before update on public.products
  for each row execute function ebc.touch_updated_at();
create index products_category_idx on public.products (store_id, category_id) where is_active;

-- The stock-keeping unit. Gowns have no barcodes or serial numbers (BRIEF §3.2):
-- stock is quantity-per-variant, and any physical gown from the bin satisfies a
-- line. There is deliberately no serialised item table anywhere in this schema.
create table public.product_variants (
  id                     uuid primary key default ebc.uuid_v7(),
  store_id               uuid not null references public.stores(id) on delete restrict,
  product_id             uuid not null references public.products(id) on delete restrict,
  sku                    text,
  size                   text,
  academic_level         text,
  colour                 text,
  fabric                 text,
  institution_id         uuid references public.institutions(id) on delete set null,
  sale_price_cents       bigint,
  hire_price_cents       bigint,
  deposit_cents          bigint,
  replacement_value_cents bigint,
  reorder_point          integer not null default 0,
  is_active              boolean     not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint variants_sale_price_ck  check (sale_price_cents        is null or sale_price_cents        >= 0),
  constraint variants_hire_price_ck  check (hire_price_cents        is null or hire_price_cents        >= 0),
  constraint variants_deposit_ck     check (deposit_cents           is null or deposit_cents           >= 0),
  constraint variants_replacement_ck check (replacement_value_cents is null or replacement_value_cents >= 0),
  constraint variants_reorder_ck     check (reorder_point >= 0)
);
select ebc.apply_store_rls('product_variants');
create trigger product_variants_touch before update on public.product_variants
  for each row execute function ebc.touch_updated_at();
create unique index variants_sku_idx on public.product_variants (store_id, sku)
  where sku is not null;
create index variants_product_idx on public.product_variants (store_id, product_id) where is_active;

-- Price lists carry institution / bulk pricing tiers.
create table public.price_lists (
  id              uuid primary key default ebc.uuid_v7(),
  store_id        uuid not null references public.stores(id) on delete restrict,
  name            text not null,
  institution_id  uuid references public.institutions(id) on delete cascade,
  effective_from  timestamptz not null default now(),
  effective_to    timestamptz,
  is_active       boolean     not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint price_lists_window_ck check (effective_to is null or effective_to > effective_from)
);
select ebc.apply_store_rls('price_lists');
create trigger price_lists_touch before update on public.price_lists
  for each row execute function ebc.touch_updated_at();

create table public.price_list_items (
  id                uuid primary key default ebc.uuid_v7(),
  store_id          uuid not null references public.stores(id) on delete restrict,
  price_list_id     uuid not null references public.price_lists(id) on delete cascade,
  variant_id        uuid not null references public.product_variants(id) on delete cascade,
  sale_price_cents  bigint,
  hire_price_cents  bigint,
  deposit_cents     bigint,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint pli_uq unique (price_list_id, variant_id),
  constraint pli_sale_ck    check (sale_price_cents is null or sale_price_cents >= 0),
  constraint pli_hire_ck    check (hire_price_cents is null or hire_price_cents >= 0),
  constraint pli_deposit_ck check (deposit_cents    is null or deposit_cents    >= 0)
);
select ebc.apply_store_rls('price_list_items');
create trigger price_list_items_touch before update on public.price_list_items
  for each row execute function ebc.touch_updated_at();

-- Minimal PII (BRIEF §5.3, POPIA). id_number is stored; ID document images are
-- never stored anywhere in this system — the shop's physical safe remains the
-- system of record for copies. See DECISIONS.md ADR-008.
create table public.customers (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  full_name      text not null,
  phone          text not null,
  email          text,
  id_number      text,
  institution_id uuid references public.institutions(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint customers_name_ck  check (length(btrim(full_name)) > 0),
  constraint customers_phone_ck check (length(btrim(phone)) > 0)
);
select ebc.apply_store_rls('customers');
create trigger customers_touch before update on public.customers
  for each row execute function ebc.touch_updated_at();

-- Phone is the primary lookup key for returns — it is what a graduate remembers,
-- not a receipt number (CLAUDE.md domain notes, BRIEF §7.1).
create index customers_phone_idx on public.customers (store_id, phone);
create index customers_name_idx  on public.customers using gin (to_tsvector('simple', full_name));
