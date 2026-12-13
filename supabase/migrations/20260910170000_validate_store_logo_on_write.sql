-- ---------------------------------------------------------------------------
-- stores.logo_data_uri accepts only an image data URI.
--
-- The column is interpolated into src="…" on every receipt, quotation and
-- invoice this system prints. packages/core now whitelists the value on the way
-- out (safeImageDataUri), but that guard lives in the app: it protects what
-- this codebase renders, and says nothing about what the column may hold.
--
-- The write path is wider than the upload form. logo_data_uri is plain text on
-- a table any owner or manager can PATCH directly through PostgREST, and the
-- admin's own uploader — which canvas-encodes to PNG and so cannot produce a
-- bad value — is only one of the ways in. This constraint is the version that
-- cannot be bypassed by not using the form.
--
-- Rejecting rather than rewriting. A trigger that stripped a bad value would
-- leave a manager staring at a branch whose logo silently did not save; a
-- constraint gives PostgREST an error the form can show.
--
-- Deliberately narrow. This is a machine-generated field with one legal shape,
-- which is what makes validating it on write correct. The free-text columns
-- beside it (trading_name, receipt_footer, a customer's name) are NOT treated
-- this way: storing them escaped would corrupt them for every other reader —
-- the POS screen, the printed name, a CSV export — and "Smith & Sons" would
-- become "Smith &amp; Sons" in the shop's own records. Those stay exactly as
-- typed and are escaped where they are rendered.
-- ---------------------------------------------------------------------------

-- No SVG: an SVG is a document that can carry script, so embedding one would
-- reintroduce what this exists to stop. Matches ALLOWED_IMAGE_TYPES in
-- packages/core/src/html.ts.
alter table public.stores
  add constraint stores_logo_data_uri_ck check (
    logo_data_uri is null
    or (
      logo_data_uri ~ '^data:(image/png|image/jpeg|image/webp|image/gif);base64,[A-Za-z0-9+/]+={0,2}$'
      -- A bound, not a policy: the uploader's own 150KB limit gives a friendlier
      -- message and fires first. This stops a direct write from parking
      -- something enormous on a row every tablet pulls on every sync.
      and length(logo_data_uri) <= 300000
    )
  );

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.stores
  where logo_data_uri is not null
    and logo_data_uri !~ '^data:(image/png|image/jpeg|image/webp|image/gif);base64,[A-Za-z0-9+/]+={0,2}$';
  if v_bad > 0 then
    raise exception 'stores_logo_data_uri_ck: % existing row(s) would not satisfy it', v_bad;
  end if;
end
$$;
