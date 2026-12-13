-- EBC Gowns POS — per-variant images + Supabase Storage bucket.
--
-- product_variants already has no image field (only products.image_path exists,
-- from Phase 2). Different sizes/colours of the same product can look different
-- enough that a photo belongs at the variant level, not just the product.

alter table public.product_variants
  add column if not exists image_path text;

-- ---------------------------------------------------------------------------
-- Storage bucket. Public READ is a deliberate, documented exception to "RLS
-- scoped by store_id" (CLAUDE.md rule 6) — an <img> tag needs a plain URL, and a
-- product photo is not sensitive data the way a customer ID number is. WRITE is
-- still store-scoped: the object path convention is `{store_id}/{variant_id}-*`,
-- and only an authenticated session whose own store_id matches the folder may
-- insert/update/delete into it.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

create policy product_images_public_read
  on storage.objects for select
  using (bucket_id = 'product-images');

create policy product_images_store_insert
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = ebc.auth_store_id()::text
  );

create policy product_images_store_update
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = ebc.auth_store_id()::text
  );

create policy product_images_store_delete
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = ebc.auth_store_id()::text
  );
