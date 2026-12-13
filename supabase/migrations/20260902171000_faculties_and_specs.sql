-- ---------------------------------------------------------------------------
-- Phase 1.2 — faculty colours and regalia specifications.
--
-- Both are things staff currently read off a photocopied sheet. Neither is a
-- rules engine: the specs are prose describing what a gown looks like, and no
-- attempt is made to parse them. They are guidance, shown read-only at the till
-- once an institution and level are chosen.
--
-- Shared, not branch-scoped, for the same reason institutions are: UCT's
-- faculty colours are a fact about UCT.
-- ---------------------------------------------------------------------------

create table public.faculties (
  id             uuid primary key default ebc.uuid_v7(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  name           text not null,
  -- The colour NAME is authoritative. "Adonis Blue", "Honeybird Blue" and
  -- "Buttercup" are trade names with no agreed hex, and deriving one would
  -- invent a fact — the swatch is optional decoration for the admin screen,
  -- never the source of truth.
  colour_name    text,
  colour_hex     text,
  notes          text,
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint faculties_hex_shape check (colour_hex is null or colour_hex ~ '^#[0-9A-Fa-f]{6}$')
);

create unique index faculties_institution_name_ci_uq
  on public.faculties (institution_id, lower(name));

create table public.institution_regalia_specs (
  id                 uuid primary key default ebc.uuid_v7(),
  institution_id     uuid not null references public.institutions(id) on delete cascade,
  -- Free text rather than an enum: the levels differ per institution, and Wits
  -- keys its specs by qualification code instead of level at all.
  academic_level     text,
  garment_type       text,
  qualification_code text,
  spec_text          text not null,
  colour_codes       text,
  source             text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index institution_regalia_specs_lookup
  on public.institution_regalia_specs (institution_id, academic_level);

alter table public.faculties enable row level security;
alter table public.institution_regalia_specs enable row level security;

-- Reference data about an institution, so it follows the institution's own
-- visibility rather than carrying a store_id of its own.
create policy faculties_select on public.faculties for select to authenticated
  using (exists (
    select 1 from public.institutions i
    where i.id = institution_id and (i.store_id is null or ebc.can_access_store(i.store_id))
  ));
create policy faculties_insert on public.faculties for insert to authenticated
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy faculties_update on public.faculties for update to authenticated
  using (ebc.auth_role() in ('owner', 'manager'))
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy faculties_delete on public.faculties for delete to authenticated
  using (ebc.auth_role() in ('owner', 'manager'));

create policy institution_regalia_specs_select on public.institution_regalia_specs for select to authenticated
  using (exists (
    select 1 from public.institutions i
    where i.id = institution_id and (i.store_id is null or ebc.can_access_store(i.store_id))
  ));
create policy institution_regalia_specs_insert on public.institution_regalia_specs for insert to authenticated
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy institution_regalia_specs_update on public.institution_regalia_specs for update to authenticated
  using (ebc.auth_role() in ('owner', 'manager'))
  with check (ebc.auth_role() in ('owner', 'manager'));
create policy institution_regalia_specs_delete on public.institution_regalia_specs for delete to authenticated
  using (ebc.auth_role() in ('owner', 'manager'));
