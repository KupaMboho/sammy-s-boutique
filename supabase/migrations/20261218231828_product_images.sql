-- Product pictures (ADR-021).
--
-- products.image_id names the picture ("<uuid>.jpg"); it syncs like any column (device
-- schema v6). The bytes live in a private Storage bucket, one folder per business:
-- "<business id>/<uuid>.jpg". A picture is never overwritten; a new photo gets a new
-- name. Old pictures are left in place (small; tidy-up later if ever needed).
-- Append-only: change with a new migration, never by editing this one.

alter table public.products add column image_id text
  check (image_id is null or image_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$');

-- Private: only signed-in people of the business, through the rules below. 1 MB cap
-- (a 600 px JPEG is ~60 KB); pictures only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', false, 1048576,
        array['image/jpeg', 'image/png', 'image/webp']);

-- Everyone in the business sees the pictures (the Sell screen shows them to all roles).
create policy product_images_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select private.my_business())::text
    and (select private.mfa_satisfied())
  );

-- Adding a picture is editing a product: owner and manager (staff_roles matrix).
create policy product_images_add on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = (select private.my_business())::text
    and (select private.my_role()) = any (array['owner', 'manager'])
    and (select private.mfa_satisfied())
  );

-- No update or delete policy: pictures are never overwritten or removed through the API.
