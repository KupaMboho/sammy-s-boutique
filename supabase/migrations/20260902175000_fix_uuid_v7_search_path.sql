-- ---------------------------------------------------------------------------
-- ebc.uuid_v7() depended on the caller's search_path.
--
-- It calls gen_random_bytes(), which pgcrypto installs into the `extensions`
-- schema. The function pinned no search_path of its own, so it resolved only
-- when the caller happened to have `extensions` on the path. PostgREST does, so
-- every insert from either app worked and the fragility stayed invisible — until
-- a migration inserted a row and failed with "function gen_random_bytes(integer)
-- does not exist".
--
-- Every table in this schema defaults its primary key to this function, so the
-- failure mode is any maintenance script, migration or job that inserts a row
-- without that particular path. Schema-qualifying the call and pinning
-- search_path makes it work the same way for every caller.
-- ---------------------------------------------------------------------------

create or replace function ebc.uuid_v7()
returns uuid
language plpgsql
volatile
set search_path = extensions, pg_catalog
as $$
declare
  v_ts_ms   bigint  := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_bytes   bytea   := extensions.gen_random_bytes(10);
begin
  -- 48-bit big-endian millisecond timestamp || version 7 || 62 bits of randomness
  return encode(
    set_bit(
      set_bit(
        substring(int8send(v_ts_ms) from 3 for 6) || v_bytes,
        52, 1),                 -- version nibble -> 0111
      53, 1)
  , 'hex')::uuid;
end;
$$;
