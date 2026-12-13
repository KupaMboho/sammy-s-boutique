-- ---------------------------------------------------------------------------
-- Multi-branch access (ADR-015).
--
-- Until now every policy read `store_id = ebc.auth_store_id()`, and
-- auth_store_id() returns the single store on the caller's JWT. That is exactly
-- right for a manager or a cashier — a branch's staff should see their branch
-- and nothing else — but it makes an owner blind outside whichever branch they
-- happen to be signed into: no group reporting, and no way to record stock
-- leaving one branch for another, because a single session could only ever
-- write to one store.
--
-- The rule becomes: an owner is group-level, everyone else is branch-scoped.
-- Cashiers, managers and the tablet's own device account are unaffected.
--
-- Note what is NOT changed. The role checks added in
-- 20260829120000_restrict_config_writes_to_admins.sql are preserved verbatim,
-- so a manager still cannot rewrite prices for their own branch, let alone
-- another's. This widens *which stores* a caller reaches, never *what they may
-- do* once there.
-- ---------------------------------------------------------------------------

create or replace function ebc.can_access_store(p_store_id uuid)
returns boolean
language sql
stable
as $$
  select p_store_id = ebc.auth_store_id()
      or ebc.auth_role() = 'owner';
$$;

comment on function ebc.can_access_store(uuid) is
  'True when the caller may act in the given store: their own branch, or any branch when they are an owner.';

-- ---------------------------------------------------------------------------
-- Rewrite every existing policy in place.
--
-- Done by substitution rather than by dropping and regenerating, because the
-- 113 policies are not uniform: 37 carry the owner/manager role check, `stores`
-- scopes by `id` rather than `store_id`, and `staff` has its own hand-written
-- shape. Regenerating from a template would silently flatten those differences.
-- Substituting only the store predicate leaves everything else exactly as it
-- was, and the assertion at the end fails the migration if any policy was
-- missed.
-- ---------------------------------------------------------------------------
do $$
declare
  r        record;
  v_qual   text;
  v_check  text;
  v_sql    text;
begin
  for r in
    select tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual like '%auth_store_id%' or with_check like '%auth_store_id%')
  loop
    v_qual := replace(
                replace(r.qual, '(store_id = ebc.auth_store_id())', 'ebc.can_access_store(store_id)'),
                '(id = ebc.auth_store_id())', 'ebc.can_access_store(id)');
    v_check := replace(
                replace(r.with_check, '(store_id = ebc.auth_store_id())', 'ebc.can_access_store(store_id)'),
                '(id = ebc.auth_store_id())', 'ebc.can_access_store(id)');

    execute format('drop policy %I on public.%I', r.policyname, r.tablename);

    v_sql := format('create policy %I on public.%I for %s to authenticated',
                    r.policyname, r.tablename, r.cmd);
    if r.qual is not null then
      v_sql := v_sql || format(' using (%s)', v_qual);
    end if;
    if r.with_check is not null then
      v_sql := v_sql || format(' with check (%s)', v_check);
    end if;
    execute v_sql;
  end loop;
end
$$;

-- The whole point of the migration is that nothing is left behind. A single
-- surviving policy would silently keep one table branch-blind for owners.
do $$
declare
  v_left integer;
begin
  select count(*) into v_left
  from pg_policies
  where schemaname = 'public'
    and (qual like '%auth_store_id%' or with_check like '%auth_store_id%');

  if v_left > 0 then
    raise exception 'multi_branch_access: % policies still scope by auth_store_id directly', v_left;
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- The generators, so tables added later inherit the new rule rather than
-- quietly reintroducing the old one.
-- ---------------------------------------------------------------------------
create or replace function ebc.apply_store_rls(
  p_table     text,
  p_immutable boolean default false
)
returns void
language plpgsql
as $$
begin
  execute format('alter table public.%I enable row level security', p_table);

  execute format($f$
    create policy %I on public.%I for select to authenticated
    using (ebc.can_access_store(store_id))
  $f$, p_table || '_select', p_table);

  execute format($f$
    create policy %I on public.%I for insert to authenticated
    with check (ebc.can_access_store(store_id))
  $f$, p_table || '_insert', p_table);

  if p_immutable then
    execute format($f$
      create trigger %I before update or delete on public.%I
      for each row execute function ebc.forbid_mutation()
    $f$, p_table || '_immutable', p_table);
  else
    execute format($f$
      create policy %I on public.%I for update to authenticated
      using (ebc.can_access_store(store_id))
      with check (ebc.can_access_store(store_id))
    $f$, p_table || '_update', p_table);

    execute format($f$
      create policy %I on public.%I for delete to authenticated
      using (ebc.can_access_store(store_id))
    $f$, p_table || '_delete', p_table);
  end if;
end;
$$;

create or replace function ebc.apply_admin_write_rls(p_table text)
returns void
language plpgsql
as $$
begin
  execute format('drop policy if exists %I on public.%I', p_table || '_insert', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_update', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_delete', p_table);

  execute format($f$
    create policy %I on public.%I for insert to authenticated
    with check (ebc.can_access_store(store_id) and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_insert', p_table);

  execute format($f$
    create policy %I on public.%I for update to authenticated
    using (ebc.can_access_store(store_id) and ebc.auth_role() in ('owner', 'manager'))
    with check (ebc.can_access_store(store_id) and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_update', p_table);

  execute format($f$
    create policy %I on public.%I for delete to authenticated
    using (ebc.can_access_store(store_id) and ebc.auth_role() in ('owner', 'manager'))
  $f$, p_table || '_delete', p_table);
end;
$$;
