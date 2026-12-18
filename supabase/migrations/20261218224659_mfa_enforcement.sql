-- Two-step sign-in, enforced by the server (ADR-020).
--
-- Authenticator codes are optional. Someone who turns them on must have given a
-- code in this session (aal2) before the server shows or takes any business data;
-- a password alone (aal1) is refused even if it goes around the website and calls
-- the API directly. People without codes are unaffected.
--
-- Restrictive policies are ANDed with the role policies (staff_roles), so they can
-- only take access away, never grant it.
-- Append-only: change with a new migration, never by editing this one.

-- True when this session has given a code, or the person has no verified
-- authenticator. Security definer: auth.mfa_factors is not readable by API roles.
create function private.mfa_satisfied() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    );
$$;

revoke all on function private.mfa_satisfied() from public, anon;
grant execute on function private.mfa_satisfied() to authenticated;

do $$
declare
  tbl text;
begin
  foreach tbl in array private.sync_tables() loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated
         using ((select private.mfa_satisfied()))
         with check ((select private.mfa_satisfied()))',
      tbl || '_mfa', tbl);
  end loop;
end;
$$;
