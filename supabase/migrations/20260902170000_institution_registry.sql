-- ---------------------------------------------------------------------------
-- Phase 1.1 — institutions become a shared, first-class registry.
--
-- `institutions` already existed, but as an accounts-receivable record: contact
-- details, billing address, VAT number, payment terms. It answered "who do we
-- invoice", not "where did this graduate study".
--
-- Those are the same organisation, so this extends the table rather than adding
-- a second one. Two tables both called some form of "institution" would be a
-- permanent source of picking the wrong one.
--
-- The significant change is scope. The table was store-scoped, which is right
-- for a billing relationship and wrong for a university: Wits is a national
-- fact, both branches serve Wits graduates, and seeding 26 universities per
-- branch means maintaining two divergent copies and merging POS "Other" entries
-- across them forever. store_id becomes nullable, where NULL means "shared by
-- every branch, including ones that do not exist yet".
--
-- Existing rows keep their store_id, so nothing in flight changes meaning.
-- ---------------------------------------------------------------------------

create table public.institution_price_groups (
  id          uuid primary key default ebc.uuid_v7(),
  code        text not null unique,
  name        text not null,
  description text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_type where typname = 'institution_type') then
    create type ebc.institution_type as enum (
      'traditional_university',
      'university_of_technology',
      'comprehensive_university',
      'private_college',
      'tvet',
      'school',
      'preschool',
      'church',
      'other'
    );
  end if;
end
$$;

alter table public.institutions
  add column if not exists short_name     text,
  add column if not exists type           ebc.institution_type,
  add column if not exists price_group_id uuid references public.institution_price_groups(id) on delete set null,
  -- Created from the POS "Other" box. Flagged so admin can review and merge
  -- rather than discovering duplicates months later.
  add column if not exists is_custom      boolean not null default false,
  add column if not exists notes          text;

-- Shared by default. A row with a store_id stays that branch's own.
alter table public.institutions alter column store_id drop not null;

comment on column public.institutions.store_id is
  'NULL means shared by every branch — the normal case for a university. A value scopes the record to one branch.';

-- Case-insensitive, so "Wits" and "WITS" cannot both exist. Partial on the
-- short name because most private colleges will not have one.
create unique index if not exists institutions_name_ci_uq on public.institutions (lower(name));
create unique index if not exists institutions_short_name_ci_uq on public.institutions (lower(short_name))
  where short_name is not null;

-- ---------------------------------------------------------------------------
-- RLS. Shared rows are readable by every branch; writes stay owner/manager, and
-- a branch-scoped row keeps the existing rule.
-- ---------------------------------------------------------------------------
alter table public.institution_price_groups enable row level security;

-- Price groups are national reference data with no branch dimension at all, so
-- they carry no store_id. Readable by any authenticated session, written by
-- owners and managers — the same shape as the config tables in ADR-012.
create policy institution_price_groups_select on public.institution_price_groups
  for select to authenticated using (true);
create policy institution_price_groups_insert on public.institution_price_groups
  for insert to authenticated with check (ebc.auth_role() in ('owner', 'manager'));
create policy institution_price_groups_update on public.institution_price_groups
  for update to authenticated using (ebc.auth_role() in ('owner', 'manager'))
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy institution_price_groups_delete on public.institution_price_groups
  for delete to authenticated using (ebc.auth_role() in ('owner', 'manager'));

drop policy if exists institutions_select on public.institutions;
drop policy if exists institutions_insert on public.institutions;
drop policy if exists institutions_update on public.institutions;
drop policy if exists institutions_delete on public.institutions;

create policy institutions_select on public.institutions for select to authenticated
  using (store_id is null or ebc.can_access_store(store_id));

-- A cashier creating one from the POS "Other" box is the exception: it must be
-- allowed, or the till cannot serve a graduate from an unlisted college. It is
-- forced to is_custom so admin sees exactly what came in that way.
create policy institutions_insert on public.institutions for insert to authenticated
  with check (
    (store_id is null or ebc.can_access_store(store_id))
    and (ebc.auth_role() in ('owner', 'manager') or is_custom)
  );

create policy institutions_update on public.institutions for update to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'))
  with check ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));

create policy institutions_delete on public.institutions for delete to authenticated
  using ((store_id is null or ebc.can_access_store(store_id)) and ebc.auth_role() in ('owner', 'manager'));
