import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type QtyTier, resolveVariantPrices, variantLabel } from "@sammys/core";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PriceCell, priceInputValue, readPriceInput } from "../components/PriceCell";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/pricing_/$priceListId")({
  component: PriceListItemsPanel,
});

interface VariantRow {
  id: string;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  colour: string | null;
  fabric: string | null;
  sale_price_cents: number | null;
  hire_price_cents: number | null;
  deposit_cents: number | null;
  products: { name: string } | null;
}

interface ItemRow {
  id: string;
  variant_id: string;
  sale_price_cents: number | null;
  hire_price_cents: number | null;
  deposit_cents: number | null;
}

interface TierRow {
  id: string;
  price_list_item_id: string;
  min_qty: number;
  sale_price_cents: number | null;
}

function label(v: VariantRow): string {
  return variantLabel({
    productName: v.products?.name ?? null,
    size: v.size,
    type: v.type,
    fabric: v.fabric,
    academicLevel: v.academic_level,
    colour: v.colour,
  });
}

function PriceListItemsPanel() {
  const { priceListId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, { sale: string; hire: string; deposit: string }>>({});
  const [tiersFor, setTiersFor] = useState<{ item: ItemRow; name: string } | null>(null);
  const [onlyPriced, setOnlyPriced] = useState(false);

  const list = useQuery({
    queryKey: ["price_lists", priceListId],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("price_lists")
        .select("id, name, store_id")
        .eq("id", priceListId)
        .single();
      if (queryError) throw queryError;
      return data;
    },
  });

  /** What this list is aimed at, shown so nobody edits prices for the wrong audience. */
  const scope = useQuery({
    queryKey: ["price_list_scopes", priceListId],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("price_list_scopes")
        .select("scope_type, scope_id")
        .eq("price_list_id", priceListId);
      if (queryError) throw queryError;
      return data;
    },
  });

  const scopeNames = useQuery({
    queryKey: ["scope-names"],
    queryFn: async () => {
      const [groups, institutions] = await Promise.all([
        supabase.from("institution_price_groups").select("id, code, name"),
        supabase.from("institutions").select("id, short_name, name"),
      ]);
      if (groups.error) throw groups.error;
      if (institutions.error) throw institutions.error;
      const map = new Map<string, string>();
      for (const row of groups.data) map.set(row.id, `${row.code} — ${row.name}`);
      for (const row of institutions.data) map.set(row.id, row.short_name ?? row.name);
      return map;
    },
  });

  const variants = useQuery({
    queryKey: ["product_variants", "pricing"],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("product_variants")
        .select(
          "id, size, type, academic_level, colour, fabric, sale_price_cents, hire_price_cents, deposit_cents, products(name)",
        )
        .eq("is_active", true);
      if (queryError) throw queryError;
      return data as unknown as VariantRow[];
    },
  });

  const items = useQuery({
    queryKey: ["price_list_items", priceListId],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("price_list_items")
        .select("id, variant_id, sale_price_cents, hire_price_cents, deposit_cents")
        .eq("price_list_id", priceListId);
      if (queryError) throw queryError;
      return data as ItemRow[];
    },
  });

  const tiers = useQuery({
    queryKey: ["price_list_item_tiers", priceListId],
    queryFn: async () => {
      const ids = (items.data ?? []).map((item) => item.id);
      if (ids.length === 0) return [] as TierRow[];
      const { data, error: queryError } = await supabase
        .from("price_list_item_tiers")
        .select("id, price_list_item_id, min_qty, sale_price_cents")
        .in("price_list_item_id", ids);
      if (queryError) throw queryError;
      return data as TierRow[];
    },
    enabled: items.isSuccess,
  });

  const itemByVariant = useMemo(() => new Map((items.data ?? []).map((i) => [i.variant_id, i])), [items.data]);
  const tiersByItem = useMemo(() => {
    const map = new Map<string, TierRow[]>();
    for (const tier of tiers.data ?? []) {
      map.set(tier.price_list_item_id, [...(map.get(tier.price_list_item_id) ?? []), tier]);
    }
    return map;
  }, [tiers.data]);

  const save = useMutation({
    mutationFn: async (variantId: string) => {
      const entry = draft[variantId];
      if (!entry || !list.data) return;

      const sale = readPriceInput(entry.sale);
      const hire = readPriceInput(entry.hire);
      const deposit = readPriceInput(entry.deposit);
      if (sale === undefined || hire === undefined || deposit === undefined) {
        throw new Error("Write a price as 800.00, or leave the box empty to use the variant's own.");
      }

      // All three blank means this list no longer prices the variant at all —
      // remove the row rather than storing an entry that overrides nothing.
      if (sale === null && hire === null && deposit === null) {
        const { error: deleteError } = await supabase
          .from("price_list_items")
          .delete()
          .eq("price_list_id", priceListId)
          .eq("variant_id", variantId);
        if (deleteError) throw deleteError;
        return;
      }

      const { error: upsertError } = await supabase.from("price_list_items").upsert(
        {
          store_id: list.data.store_id,
          price_list_id: priceListId,
          variant_id: variantId,
          sale_price_cents: sale,
          hire_price_cents: hire,
          deposit_cents: deposit,
        },
        { onConflict: "price_list_id,variant_id" },
      );
      if (upsertError) throw upsertError;
    },
    onSuccess: async (_data, variantId) => {
      setError(null);
      setDraft((current) => {
        const next = { ...current };
        delete next[variantId];
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["price_list_items", priceListId] });
      await queryClient.invalidateQueries({ queryKey: ["price_lists"] });
    },
    onError: (mutationError) => setError(errorMessage(mutationError, "Could not save that price")),
  });

  const rows = useMemo(() => {
    const all = variants.data ?? [];
    return onlyPriced ? all.filter((variant) => itemByVariant.has(variant.id)) : all;
  }, [variants.data, onlyPriced, itemByVariant]);

  const scopeRow = scope.data?.[0];
  const scopeLabel =
    scopeRow === undefined
      ? null
      : scopeRow.scope_type === "global"
        ? "Everyone"
        : `${scopeRow.scope_type === "institution_group" ? "Group" : "Institution"}: ${
            scopeRow.scope_id === null ? "—" : (scopeNames.data?.get(scopeRow.scope_id) ?? "unknown")
          }`;

  return (
    <div>
      <PageHeader
        title={list.data?.name ?? "Price list"}
        description="Set what this list charges. Leave a box empty to use the variant's own price — not the same as typing 0, which charges nothing."
        actions={
          <Button variant="ghost" onClick={() => void navigate({ to: "/pricing" })}>
            Back to pricing
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-sm">
        {scopeLabel !== null && <Badge variant="outline">Applies to: {scopeLabel}</Badge>}
        <Badge variant="secondary">
          {list.data?.store_id === null ? "All branches" : "This branch only"}
        </Badge>
      </div>

      <p className="mt-sm text-sm text-muted-foreground">
        Leave a box empty to charge the variant&rsquo;s own price — that is not the same as typing 0, which
        charges nothing. The right-hand column shows what a customer actually pays and where the figure came
        from.
      </p>

      <div className="mt-sm">
        <label className="flex items-center gap-xs text-sm text-muted-foreground">
          <input
            type="checkbox"
            className="accent-primary"
            checked={onlyPriced}
            onChange={(event) => setOnlyPriced(event.target.checked)}
          />
          Only show variants this list prices
        </label>
      </div>

      {error && <p className="mt-md text-sm text-danger-fg">{error}</p>}

      {(list.isPending || variants.isPending || items.isPending) && (
        <p className="mt-md text-sm text-muted-foreground">Loading...</p>
      )}

      {variants.isSuccess && rows.length === 0 && (
        <div className="mt-md">
          <EmptyState
            title={onlyPriced ? "This list prices nothing yet" : "No active variants"}
            description={
              onlyPriced
                ? "Every variant falls through to its own price. Set a figure against one to start overriding."
                : "Add products and variants before pricing them."
            }
          />
        </div>
      )}

      {rows.length > 0 && (
        <div className="mt-md overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-sm py-sm">Variant</th>
                <th className="px-sm py-sm text-right">Sale</th>
                <th className="px-sm py-sm text-right">Hire</th>
                <th className="px-sm py-sm text-right">Deposit</th>
                <th className="px-sm py-sm">Customer pays</th>
                <th className="px-sm py-sm" />
              </tr>
            </thead>
            <tbody>
              {rows.map((variant) => {
                const item = itemByVariant.get(variant.id) ?? null;
                const itemTiers = item === null ? [] : (tiersByItem.get(item.id) ?? []);
                const entry = draft[variant.id] ?? {
                  sale: priceInputValue(item?.sale_price_cents ?? null),
                  hire: priceInputValue(item?.hire_price_cents ?? null),
                  deposit: priceInputValue(item?.deposit_cents ?? null),
                };
                const dirty = draft[variant.id] !== undefined;

                const update = (field: "sale" | "hire" | "deposit", value: string) =>
                  setDraft((current) => ({ ...current, [variant.id]: { ...entry, [field]: value } }));

                // The same resolver the till uses, so this column cannot drift
                // from what a customer is actually charged.
                const resolved = resolveVariantPrices(
                  {
                    salePriceCents: variant.sale_price_cents,
                    hirePriceCents: variant.hire_price_cents,
                    depositCents: variant.deposit_cents,
                  },
                  item === null
                    ? null
                    : {
                        priceListId,
                        variantId: variant.id,
                        salePriceCents: item.sale_price_cents,
                        hirePriceCents: item.hire_price_cents,
                        depositCents: item.deposit_cents,
                        tiers: itemTiers.map(
                          (tier): QtyTier => ({ minQty: tier.min_qty, salePriceCents: tier.sale_price_cents }),
                        ),
                      },
                  1,
                );

                return (
                  <tr key={variant.id} className="border-t border-border align-top">
                    <td className="px-sm py-sm">
                      <p className="text-foreground">{label(variant)}</p>
                      <p className="mt-xs flex flex-wrap items-center gap-xs text-xs text-muted-foreground">
                        <span>Own price:</span>
                        <PriceCell cents={variant.sale_price_cents} fallsBackTo="nothing — no price is set at all" />
                        <span>sale ·</span>
                        <PriceCell cents={variant.hire_price_cents} fallsBackTo="nothing — no price is set at all" />
                        <span>hire</span>
                      </p>
                      {itemTiers.length > 0 && (
                        <p className="mt-xs text-xs text-muted-foreground">
                          {itemTiers
                            .slice()
                            .sort((a, b) => a.min_qty - b.min_qty)
                            .map((tier) => `${tier.min_qty}+`)
                            .join(", ")}{" "}
                          quantity break{itemTiers.length === 1 ? "" : "s"}
                        </p>
                      )}
                    </td>
                    <td className="px-sm py-sm">
                      <Input
                        inputMode="decimal"
                        placeholder="—"
                        aria-label={`Sale price for ${label(variant)}`}
                        className="w-24 text-right"
                        value={entry.sale}
                        onChange={(e) => update("sale", e.target.value)}
                      />
                    </td>
                    <td className="px-sm py-sm">
                      <Input
                        inputMode="decimal"
                        placeholder="—"
                        aria-label={`Hire price for ${label(variant)}`}
                        className="w-24 text-right"
                        value={entry.hire}
                        onChange={(e) => update("hire", e.target.value)}
                      />
                    </td>
                    <td className="px-sm py-sm">
                      <Input
                        inputMode="decimal"
                        placeholder="—"
                        aria-label={`Deposit for ${label(variant)}`}
                        className="w-24 text-right"
                        value={entry.deposit}
                        onChange={(e) => update("deposit", e.target.value)}
                      />
                    </td>
                    <td className="px-sm py-sm">
                      <PriceCell cents={resolved.salePriceCents} fallsBackTo="nothing — no price is set at all" />
                      <p className="text-xs text-muted-foreground">
                        {resolved.explanation.salePriceSource === "variant"
                          ? "from the variant"
                          : resolved.explanation.salePriceSource === "item"
                            ? "from this list"
                            : `from the ${resolved.explanation.tierMinQty}+ break`}
                      </p>
                    </td>
                    <td className="px-sm py-sm whitespace-nowrap">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!dirty || save.isPending}
                        onClick={() => save.mutate(variant.id)}
                      >
                        Save
                      </Button>
                      {item !== null && (
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => setTiersFor({ item, name: label(variant) })}
                        >
                          Breaks
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tiersFor !== null && (
        <TierEditor
          item={tiersFor.item}
          variantName={tiersFor.name}
          tiers={tiersByItem.get(tiersFor.item.id) ?? []}
          onClose={() => setTiersFor(null)}
          onChanged={async () => {
            await queryClient.invalidateQueries({ queryKey: ["price_list_item_tiers", priceListId] });
          }}
        />
      )}
    </div>
  );
}

/**
 * Quantity breaks for one priced variant.
 *
 * The rule shown to the user is the rule the resolver implements: the highest
 * break at or below the quantity ordered wins, and an empty price on a break
 * means it sets no price of its own rather than meaning free.
 */
function TierEditor({
  item,
  variantName,
  tiers,
  onClose,
  onChanged,
}: {
  readonly item: ItemRow;
  readonly variantName: string;
  readonly tiers: readonly TierRow[];
  readonly onClose: () => void;
  readonly onChanged: () => Promise<void>;
}) {
  const [minQty, setMinQty] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<string | null>(null);

  const sorted = useMemo(() => [...tiers].sort((a, b) => a.min_qty - b.min_qty), [tiers]);

  const add = useMutation({
    mutationFn: async () => {
      const qty = Number.parseInt(minQty.trim(), 10);
      if (!Number.isInteger(qty) || qty < 1) throw new Error("A break starts at a quantity of 1 or more.");
      const cents = readPriceInput(price);
      if (cents === undefined) throw new Error("Write the price as 160.00, or leave it empty.");
      if (sorted.some((tier) => tier.min_qty === qty)) throw new Error(`There is already a break at ${qty}.`);

      const { error: insertError } = await supabase.from("price_list_item_tiers").insert({
        price_list_item_id: item.id,
        min_qty: qty,
        sale_price_cents: cents,
      });
      if (insertError) throw insertError;
    },
    onSuccess: async () => {
      setMinQty("");
      setPrice("");
      setError(null);
      await onChanged();
    },
    onError: (mutationError) => setError(errorMessage(mutationError, "Could not add that break")),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: deleteError } = await supabase.from("price_list_item_tiers").delete().eq("id", id);
      if (deleteError) throw deleteError;
    },
    onSuccess: onChanged,
  });

  return (
    <Modal title={`Quantity breaks — ${variantName}`} onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        The highest break at or below the quantity ordered is the one that applies. An empty price means that
        break sets no price of its own and falls through to the list.
      </p>

      {sorted.length === 0 && (
        <p className="mt-md text-sm text-muted-foreground">
          No breaks yet — every quantity pays the list price.
        </p>
      )}

      {sorted.length > 0 && (
        <table className="mt-md w-full text-left text-sm">
          <thead className="bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-sm py-xs">From</th>
              <th className="px-sm py-xs text-right">Unit price</th>
              <th className="px-sm py-xs" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((tier) => (
              <tr key={tier.id} className="border-t border-border">
                <td className="px-sm py-xs tabular-nums text-foreground">{tier.min_qty}+</td>
                <td className="px-sm py-xs text-right">
                  <PriceCell cents={tier.sale_price_cents} fallsBackTo="list price" />
                </td>
                <td className="px-sm py-xs text-right">
                  <Button variant="link" size="sm" className="text-danger-fg" onClick={() => remove.mutate(tier.id)}>
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="mt-md flex items-end gap-sm">
        <div>
          <label className="block text-xs font-medium text-muted-foreground" htmlFor="tier-qty">
            From quantity
          </label>
          <Input
            id="tier-qty"
            inputMode="numeric"
            className="mt-xs w-24"
            placeholder="10"
            value={minQty}
            onChange={(event) => setMinQty(event.target.value)}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground" htmlFor="tier-price">
            Unit price
          </label>
          <Input
            id="tier-price"
            inputMode="decimal"
            className="mt-xs w-28"
            placeholder="160.00"
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
        </div>
        <Button onClick={() => add.mutate()} disabled={minQty.trim() === "" || add.isPending}>
          {add.isPending ? "Adding..." : "Add break"}
        </Button>
      </div>

      {error !== null && <p className="mt-sm text-sm text-danger-fg">{error}</p>}

      <div className="mt-lg flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}
