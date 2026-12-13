-- ---------------------------------------------------------------------------
-- product_variants.type — a free-text descriptor alongside size/colour/fabric.
--
-- Requested by the owner while entering the real catalogue. Deliberately free
-- text rather than an enum or a lookup table: nobody has stated the permitted
-- values, and inventing a fixed list would be exactly the kind of guessed
-- business rule CLAUDE.md rule 2 forbids. If a settled vocabulary emerges from
-- real use, tightening a text column into a constrained one later is a small
-- migration; unpicking a wrong enum that staff have already worked around is
-- not.
--
-- Nullable, because every existing variant predates the column and none of them
-- can be given a value without guessing what it should be.
--
-- Note this sits beside `academic_level`, which the live catalogue already uses
-- for non-academic values ("Legal" on Attorney Gowns). The two are kept
-- separate on the owner's instruction rather than merged.
-- ---------------------------------------------------------------------------

alter table public.product_variants
  add column if not exists type text;

comment on column public.product_variants.type is
  'Free-text variant descriptor entered by an admin. No fixed vocabulary — see migration notes.';
