-- ---------------------------------------------------------------------------
-- Branch isolation: can any signed-in session reach another branch's data?
--
-- Run against the live database with `supabase db query --linked "$(cat
-- scripts/branch-isolation-check.sql)"`. Everything runs inside a transaction
-- that rolls back, so it writes nothing.
--
-- This exists because the portal twice showed one branch's name over another
-- branch's data. RLS was right both times and the screen was wrong, which is
-- the harder failure to notice — so this checks the layer that actually
-- guarantees the separation, per role, table by table.
-- ---------------------------------------------------------------------------
begin;

do $$
declare
  v_mine uuid; v_other uuid; v_role text; v_out text := ''; t text; n int; visible int;
  c_tables text[] := array[
    'stock_levels','staff','devices','hire_policies','damage_fee_tiers','settings',
    'transactions','transaction_lines','payments','shifts','cash_movements','customers',
    'hire_agreements','hire_lines','reservations','orders','order_lines','stock_movements',
    'audit_log','deposit_ledger'
  ];
  -- Shared by design (ADR-020 and the shared-catalogue migration): every branch
  -- sees one catalogue, one set of prices, one list of institutions.
  c_shared text[] := array[
    'products','product_variants','categories','price_lists','price_list_items',
    'price_list_scopes','price_list_item_tiers','institutions','institution_price_groups',
    'faculties','institution_regalia_specs'
  ];
begin
  select id into v_mine  from public.stores where trading_name = 'THE GOWN FACTORY';
  select id into v_other from public.stores where trading_name = 'EBC GOWNS FLORIDA';

  foreach v_role in array array['device', 'cashier', 'manager'] loop
    perform set_config('request.jwt.claims',
      json_build_object('sub', gen_random_uuid()::text, 'role', 'authenticated',
        'app_metadata', json_build_object('store_id', v_mine::text, 'role', v_role))::text, true);
    perform set_config('role', 'authenticated', true);

    v_out := v_out || upper(v_role) || ' at THE GOWN FACTORY' || E'\n';

    -- 1. Branch-scoped tables must show nothing belonging to another branch.
    foreach t in array c_tables loop
      execute format('select count(*) from public.%I where store_id is not null and store_id <> $1', t)
        into n using v_mine;
      if n > 0 then
        v_out := v_out || '  LEAK  ' || t || ': ' || n || ' foreign rows' || E'\n';
      end if;
    end loop;

    -- 2. Shared tables are expected to be visible, and are useless if they are not.
    foreach t in array c_shared loop
      execute format('select count(*) from public.%I', t) into visible;
      if visible = 0 then
        v_out := v_out || '  EMPTY ' || t || ' — shared data not reaching this role' || E'\n';
      end if;
    end loop;

    -- 3. Writing to another branch must be refused.
    begin
      execute format(
        'insert into public.stock_movements (store_id, variant_id, reason, qty_delta, occurred_at, recorded_at)
         select $1, id, ''adjustment'', 1, now(), now() from public.product_variants limit 1')
        using v_other;
      v_out := v_out || '  LEAK  wrote a stock movement into another branch' || E'\n';
    exception when others then
      null;  -- refused, as it must be
    end;

    perform set_config('role', 'postgres', true);
  end loop;

  if position('LEAK' in v_out) = 0 and position('EMPTY' in v_out) = 0 then
    v_out := v_out || E'\nPASS — no role reached another branch, and shared data reached every role.';
  else
    v_out := v_out || E'\nFAIL — see the lines above.';
  end if;

  perform set_config('ebc.isolation', v_out, false);
end $$;

select current_setting('ebc.isolation') as result;
rollback;
