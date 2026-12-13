-- ---------------------------------------------------------------------------
-- Phase 1.3 — variant attributes, and capturing the graduate's details on the
-- line rather than in the catalogue.
--
-- This is the decision from §4.5, taken deliberately: a stocked variant stays a
-- physical bin — garment type, size, fabric, cut, colour — because that is what
-- is actually on a shelf. Institution, faculty, qualification and the resolved
-- colour are properties of a *sale*, and are captured on the line.
--
-- The alternative was a variant per institution × faculty × level × fabric ×
-- size: roughly 180 institution-faculty pairs × 8 levels × 2 fabrics × 6 sizes,
-- about 17,000 rows against 12 today, none of which would ever carry stock, all
-- of which would need pricing, listing and CSV round-tripping. This keeps the
-- catalogue at a size a person can read.
--
-- The columns land on BOTH transaction_lines and order_lines. A counter sale
-- writes transaction_lines; only quotes and bulk orders write order_lines. The
-- brief said "order_lines (or equivalent)" — adding them to one would silently
-- lose the capture for every walk-in graduate, which is the common case.
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'garment_type') then
    create type ebc.garment_type as enum (
      'gown', 'cap', 'hood', 'sash', 'belt', 'bib', 'tassel', 'bonnet', 'tam', 'stole', 'set'
    );
  end if;
  if not exists (select 1 from pg_type where typname = 'hood_style') then
    create type ebc.hood_style as enum ('plain', 'one_cord', 'two_cords', 'v_shape', 'petersham');
  end if;
  if not exists (select 1 from pg_type where typname = 'garment_trim') then
    create type ebc.garment_trim as enum ('none', 'silver', 'gold', 'pipping', 'lined');
  end if;
end
$$;

alter table public.product_variants
  add column if not exists garment_type     ebc.garment_type,
  add column if not exists hood_style       ebc.hood_style,
  add column if not exists trim             ebc.garment_trim,
  add column if not exists faculty_id       uuid references public.faculties(id) on delete set null,
  add column if not exists is_made_to_order boolean not null default false,
  add column if not exists is_stock_tracked boolean not null default true;

comment on column public.product_variants.is_stock_tracked is
  'False for made-to-order items, which must never decrement qty_on_hand — there is no bin to take them from.';

-- product_variants.institution_id predates this work and nothing reads it:
-- institution pricing goes through price lists, and the graduate''s institution
-- now lives on the line. Left in place (this change set drops nothing) but
-- marked so it is not mistaken for a live route.
comment on column public.product_variants.institution_id is
  'DEPRECATED — unused. Institution pricing resolves through price_list_scopes; the graduate''s institution is captured on the sale line.';

-- ---------------------------------------------------------------------------
-- The capture columns. resolved_colour is a snapshot on purpose: if admin later
-- corrects a faculty''s colour, a gown already sold must not retroactively
-- change what it was made in.
-- ---------------------------------------------------------------------------
alter table public.transaction_lines
  add column if not exists institution_id          uuid references public.institutions(id) on delete set null,
  add column if not exists faculty_id              uuid references public.faculties(id) on delete set null,
  add column if not exists academic_level          text,
  add column if not exists resolved_colour         text,
  add column if not exists custom_institution_name text;

alter table public.order_lines
  add column if not exists institution_id          uuid references public.institutions(id) on delete set null,
  add column if not exists faculty_id              uuid references public.faculties(id) on delete set null,
  add column if not exists academic_level          text,
  add column if not exists resolved_colour         text,
  add column if not exists custom_institution_name text;

comment on column public.transaction_lines.resolved_colour is
  'The faculty colour as it stood when this was sold. Never recomputed — correcting a faculty colour must not rewrite history.';
comment on column public.order_lines.resolved_colour is
  'The faculty colour as it stood when this was ordered. Never recomputed.';
