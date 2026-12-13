-- EBC Gowns POS — stores, devices, staff, settings, effective-dated policy, audit log.

-- ---------------------------------------------------------------------------
-- stores. One store today (28 Goldman Street, Florida, Roodepoort — OQ1), but
-- every transactional table carries store_id from day one (CLAUDE.md rule 7).
-- Contact fields are nullable and start empty: the receipt refuses to print an
-- unconfigured contact block rather than guessing (OQ22 — the mobile number is
-- still contested, OQ3 — the CIPC number is not known yet).
-- ---------------------------------------------------------------------------
create table public.stores (
  id                  uuid primary key default ebc.uuid_v7(),
  trading_name        text        not null,
  legal_name          text,
  registration_number text,
  vat_number          text,
  is_vat_registered   boolean     not null default false,
  vat_rate_bp         integer     not null default 0,   -- basis points; 15% = 1500
  address_line1       text,
  address_line2       text,
  city                text,
  postal_code         text,
  phone_mobile        text,
  phone_landline      text,
  email               text,
  website             text,
  receipt_footer      text,
  timezone            text        not null default 'Africa/Johannesburg',
  currency_code       text        not null default 'ZAR',
  is_active           boolean     not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint stores_vat_rate_ck check (vat_rate_bp between 0 and 10000),
  constraint stores_vat_ck check (not is_vat_registered or vat_number is not null)
);

alter table public.stores enable row level security;
create policy stores_select on public.stores for select to authenticated
  using (id = ebc.auth_store_id());
create policy stores_update on public.stores for update to authenticated
  using (id = ebc.auth_store_id() and ebc.auth_role() in ('owner', 'manager'))
  with check (id = ebc.auth_store_id());
create trigger stores_touch before update on public.stores
  for each row execute function ebc.touch_updated_at();

-- ---------------------------------------------------------------------------
-- devices. One tablet today (OQ6). device_code is the human-readable segment of
-- the offline receipt reference EBC-{DEVICE_CODE}-{YYMMDD}-{seq} (BRIEF §5.2).
-- ---------------------------------------------------------------------------
create table public.devices (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  device_code    text not null,
  label          text not null,
  auth_user_id   uuid references auth.users(id) on delete set null,
  last_seen_at   timestamptz,
  last_sync_at   timestamptz,
  is_active      boolean     not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint devices_code_uq unique (store_id, device_code),
  constraint devices_code_ck check (device_code ~ '^[A-Z0-9]{2,8}$')
);
select ebc.apply_store_rls('devices');
create trigger devices_touch before update on public.devices
  for each row execute function ebc.touch_updated_at();

-- ---------------------------------------------------------------------------
-- staff. Two users today: a manager and a cashier (OQ6). Role is an enum, not a
-- permissions matrix — see DECISIONS.md ADR-004. pin_hash is verified locally on
-- the device so unlocking works offline; it is never returned to the web client.
-- ---------------------------------------------------------------------------
create table public.staff (
  id            uuid primary key default ebc.uuid_v7(),
  store_id      uuid not null references public.stores(id) on delete restrict,
  full_name     text not null,
  role          ebc.staff_role not null,
  pin_hash      text,
  auth_user_id  uuid references auth.users(id) on delete set null,
  is_active     boolean     not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint staff_name_ck check (length(btrim(full_name)) > 0)
);
select ebc.apply_store_rls('staff');
create trigger staff_touch before update on public.staff
  for each row execute function ebc.touch_updated_at();
create index staff_store_active_idx on public.staff (store_id) where is_active;

-- ---------------------------------------------------------------------------
-- hire_policies. Effective-dated, never updated in place (ADR-007). Editing a
-- fee inserts a new row; fee calculation resolves the policy in force at the
-- hire's occurred_at, so raising the late fee never rewrites what a past hire
-- owed. No row is created by this migration — the manager sets the first one in
-- Settings on first run, and hire checkout is blocked until then (rule 1 + 2).
-- ---------------------------------------------------------------------------
create table public.hire_policies (
  id                        uuid primary key default ebc.uuid_v7(),
  store_id                  uuid not null references public.stores(id) on delete restrict,
  effective_from            timestamptz not null,
  hire_period_days          integer not null,
  grace_period_days         integer not null default 0,
  late_fee_cents_per_day    bigint  not null,   -- per item per day overdue (OQ11: R100.00 = 10000)
  default_deposit_cents     bigint  not null,
  created_by_staff_id       uuid references public.staff(id) on delete set null,
  note                      text,
  created_at                timestamptz not null default now(),
  constraint hire_policies_period_ck    check (hire_period_days > 0),
  constraint hire_policies_grace_ck     check (grace_period_days >= 0),
  constraint hire_policies_late_fee_ck  check (late_fee_cents_per_day >= 0),
  constraint hire_policies_deposit_ck   check (default_deposit_cents >= 0),
  constraint hire_policies_effective_uq unique (store_id, effective_from)
);
select ebc.apply_store_rls('hire_policies', p_immutable => true);
create index hire_policies_lookup_idx
  on public.hire_policies (store_id, effective_from desc);

-- ---------------------------------------------------------------------------
-- damage_fee_tiers. Deliberately empty (OQ10). The client's answer — "damaged,
-- lost, tiered etc, you know it" — is not a rule, and inventing the percentages
-- here would violate CLAUDE.md rule 2. A return flagged damaged surfaces
-- "damage fee policy not configured" until a manager defines these.
-- ---------------------------------------------------------------------------
create table public.damage_fee_tiers (
  id             uuid primary key default ebc.uuid_v7(),
  store_id       uuid not null references public.stores(id) on delete restrict,
  label          text not null,
  condition      ebc.item_condition not null,
  basis          ebc.damage_basis   not null,
  amount_cents   bigint,     -- when basis = fixed_cents
  percent_bp     integer,    -- when basis = pct_of_*  (basis points)
  sort_order     integer not null default 0,
  is_active      boolean     not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint damage_tier_condition_ck check (condition in ('damaged', 'lost')),
  constraint damage_tier_amount_ck check (
    (basis = 'fixed_cents' and amount_cents is not null and amount_cents >= 0 and percent_bp is null)
    or (basis <> 'fixed_cents' and percent_bp is not null and percent_bp between 0 and 10000
        and amount_cents is null)
  )
);
select ebc.apply_store_rls('damage_fee_tiers');
create trigger damage_fee_tiers_touch before update on public.damage_fee_tiers
  for each row execute function ebc.touch_updated_at();

-- ---------------------------------------------------------------------------
-- settings. Free-form store configuration that isn't money policy. Money policy
-- goes in hire_policies precisely because it must be effective-dated.
-- ---------------------------------------------------------------------------
create table public.settings (
  store_id    uuid not null references public.stores(id) on delete cascade,
  key         text not null,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  primary key (store_id, key)
);
select ebc.apply_store_rls('settings');
create trigger settings_touch before update on public.settings
  for each row execute function ebc.touch_updated_at();

-- ---------------------------------------------------------------------------
-- audit_log. Append-only. Every manager override (void, refund, price override,
-- discount above threshold, stock adjustment, deposit forfeit, high-variance
-- shift close) writes a row with actor, reason and before/after (BRIEF §5.3).
-- id_number is never written here in plaintext (ADR-008).
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id                uuid primary key default ebc.uuid_v7(),
  store_id          uuid not null references public.stores(id) on delete restrict,
  actor_staff_id    uuid references public.staff(id) on delete set null,
  approver_staff_id uuid references public.staff(id) on delete set null,
  device_id         uuid references public.devices(id) on delete set null,
  action            text not null,
  entity_table      text not null,
  entity_id         uuid,
  reason            text,
  before_value      jsonb,
  after_value       jsonb,
  occurred_at       timestamptz not null,
  recorded_at       timestamptz not null default now()
);
select ebc.apply_store_rls('audit_log', p_immutable => true);
create index audit_log_lookup_idx on public.audit_log (store_id, occurred_at desc);
create index audit_log_entity_idx on public.audit_log (entity_table, entity_id);
