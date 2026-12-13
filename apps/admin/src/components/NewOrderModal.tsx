import type { OrderType } from "@sammys/db";
import { useMemo, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import type { Json } from "@sammys/db";
import { useMutation, useQuery } from "@tanstack/react-query";
import { formatZar, parseZarToCents } from "@sammys/core";
import { Modal } from "./Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useActiveStoreId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";



const TYPES: { value: OrderType; label: string }[] = [
  { value: "institution_bulk", label: "Institution bulk" },
  { value: "custom_manufacture", label: "Custom manufacture" },
  { value: "courier_delivery", label: "Courier delivery" },
];

interface VariantRow {
  id: string;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  colour: string | null;
  fabric: string | null;
  sale_price_cents: number | null;
  products: { name: string } | null;
}

interface InstitutionRow {
  id: string;
  name: string;
}

function variantLabel(v: VariantRow): string {
  return [v.products?.name, v.size, v.type, v.academic_level, v.colour, v.fabric].filter(Boolean).join(" — ") || "Unnamed variant";
}

/**
 * Taking an order in the office.
 *
 * The tablet could already do this, and for a walk-in that is the right place.
 * A bulk order is not a counter transaction: a university phones, wants two
 * hundred gowns across a dozen sizes, and expects an invoice on account. Typing
 * that on a tablet between customers is the wrong tool.
 *
 * Quantities are entered against the whole catalogue at once rather than added
 * one line at a time, because the real input is a spreadsheet of sizes and the
 * screen should look like the thing being copied from.
 */
export function NewOrderModal({ onClose, onCreated }: { readonly onClose: () => void; readonly onCreated: (reference: string) => void }) {
  const storeId = useActiveStoreId();
  const [type, setType] = useState<OrderType>("institution_bulk");
  const [institutionId, setInstitutionId] = useState("");
  const [promisedDate, setPromisedDate] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("30");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const institutions = useQuery({
    queryKey: ["institutions", "options"],
    queryFn: async () => {
      const { data, error: queryError } = await supabase.from("institutions").select("id, name").eq("is_active", true).order("name");
      if (queryError) throw queryError;
      return data as InstitutionRow[];
    },
  });

  const variants = useQuery({
    queryKey: ["product_variants", "order"],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("product_variants")
        .select("id, size, type, academic_level, colour, fabric, sale_price_cents, products(name)")
        .eq("is_active", true);
      if (queryError) throw queryError;
      return data as unknown as VariantRow[];
    },
  });

  // Memoised because `?? []` builds a fresh array each render, which would
  // invalidate the lines useMemo below on every keystroke.
  const rows = useMemo(() => variants.data ?? [], [variants.data]);

  const lines = useMemo(
    () =>
      rows
        .map((variant) => {
          const qty = Number(quantities[variant.id] ?? "");
          if (!Number.isFinite(qty) || qty <= 0) return null;
          const typed = (prices[variant.id] ?? "").trim();
          // A blank price means "the usual" — the variant's own price. Only a
          // typed figure overrides it, so a negotiated rate is always a
          // deliberate act rather than a default nobody noticed.
          //
          // But a variant with no own price has no usual, and `?? 0` turned that
          // into an order line for R0.00 — a real giveaway that reads exactly
          // like a deliberate one. That is not hypothetical: hoods and doctoral
          // gowns carry no base price by design, because they are priced by
          // their institution's group list. The line is flagged instead, and
          // the order cannot be saved until someone types a figure.
          const unit = typed === "" ? variant.sale_price_cents : parseZarToCents(typed);
          return { variantId: variant.id, qty, unitPriceCents: unit };
        })
        .filter((line): line is { variantId: string; qty: number; unitPriceCents: number | null } => line !== null),
    [rows, quantities, prices],
  );

  const unpriced = lines.filter((line) => line.unitPriceCents === null);
  const totalCents = lines.reduce((sum, line) => sum + (line.unitPriceCents ?? 0) * line.qty, 0);

  const create = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("No branch in scope");
      // Belt and braces: canSubmit already blocks this, but an order that
      // silently books a gown at nothing is worth refusing twice.
      if (unpriced.length > 0) {
        throw new Error("Some lines have no price. Type a figure for each before saving.");
      }
      const reference = `ORD-${new Date().toLocaleDateString("en-CA").replace(/-/g, "")}-${String(Date.now() % 1000).padStart(3, "0")}`;
      const terms = paymentTerms.trim() === "" ? null : Number(paymentTerms);

      // The header and its lines go in one transaction, through the same RPC
      // every till sale uses. Inserting them separately left a real failure
      // mode: the order committed, the lines did not, and what remained looked
      // like a genuine order for R0.00 that someone had to notice and clean up.
      // Now either all of it lands or none of it does.
      //
      // The id is generated here rather than by the database because the lines
      // have to reference it inside the same batch, and a batch cannot read
      // back a generated key. UUIDv7 keeps it time-ordered (CLAUDE.md rule 8).
      const orderId = uuidv7();

      const { error: batchError } = await supabase.rpc("apply_mutation_batch", {
        p_mutations: [
          {
            table: "orders",
            payload: {
              id: orderId,
              store_id: storeId,
              institution_id: institutionId === "" ? null : institutionId,
              type,
              status: "quoted",
              reference,
              quote_total_cents: totalCents,
              deposit_paid_cents: 0,
              balance_due_cents: totalCents,
              payment_terms_days: terms,
              promised_date: promisedDate === "" ? null : promisedDate,
            },
          },
          ...lines.map((line) => ({
            table: "order_lines",
            payload: {
              id: uuidv7(),
              store_id: storeId,
              order_id: orderId,
              variant_id: line.variantId,
              description: null,
              qty: line.qty,
              unit_price_cents: line.unitPriceCents ?? 0,
              line_total_cents: (line.unitPriceCents ?? 0) * line.qty,
            },
          })),
        ] as unknown as Json,
      });
      if (batchError) throw batchError;

      return reference;
    },
    onSuccess: (reference) => onCreated(reference),
    onError: (mutationError) => setError(errorMessage(mutationError, "Could not create the order")),
  });

  const needsInstitution = type === "institution_bulk";
  const canSubmit =
    lines.length > 0 && unpriced.length === 0 && (!needsInstitution || institutionId !== "");

  return (
    <Modal title="New order" onClose={onClose}>
      <div className="grid gap-md">
        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground">Type</label>
            <Select value={type} onValueChange={(value) => setType(value as OrderType)}>
              <SelectTrigger className="mt-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground">Institution</label>
            <Select value={institutionId} onValueChange={setInstitutionId}>
              <SelectTrigger className="mt-xs">
                <SelectValue placeholder={needsInstitution ? "Required" : "Optional"} />
              </SelectTrigger>
              <SelectContent>
                {(institutions.data ?? []).map((i) => (
                  <SelectItem key={i.id} value={i.id}>
                    {i.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="promised">
              Promised date
            </label>
            <Input id="promised" type="date" className="mt-xs" value={promisedDate} onChange={(e) => setPromisedDate(e.target.value)} />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="terms">
              Payment terms (days)
            </label>
            <Input id="terms" inputMode="numeric" className="mt-xs" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} />
            <p className="mt-xs text-xs text-muted-foreground">Blank means due on receipt — goods do not leave against a balance.</p>
          </div>
        </div>

        {variants.isPending && <p className="text-sm text-muted-foreground">Loading catalogue...</p>}

        {rows.length > 0 && (
          <div className="max-h-[40vh] overflow-y-auto rounded-lg border border-border">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-sm py-sm">Variant</th>
                  <th className="px-sm py-sm text-right">Qty</th>
                  <th className="px-sm py-sm text-right">Unit price</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((variant) => (
                  <tr key={variant.id} className="border-t border-border">
                    <td className="px-sm py-sm">
                      <p className="text-foreground">{variantLabel(variant)}</p>
                      {/* "Usual R0.00" for a variant with no price read as a
                          real figure. It has no usual — say so, and make the
                          price box the thing to fill in. */}
                      {variant.sale_price_cents === null ? (
                        <p className="text-xs text-warning-fg">No set price — type one to order this</p>
                      ) : (
                        <p className="text-xs text-muted-foreground">Usual {formatZar(variant.sale_price_cents)}</p>
                      )}
                    </td>
                    <td className="px-sm py-sm text-right">
                      <Input
                        inputMode="numeric"
                        placeholder="0"
                        className="w-20 text-right"
                        value={quantities[variant.id] ?? ""}
                        onChange={(e) => setQuantities((q) => ({ ...q, [variant.id]: e.target.value }))}
                      />
                    </td>
                    <td className="px-sm py-sm text-right">
                      <Input
                        inputMode="decimal"
                        placeholder="usual"
                        className="w-24 text-right"
                        value={prices[variant.id] ?? ""}
                        onChange={(e) => setPrices((p) => ({ ...p, [variant.id]: e.target.value }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {unpriced.length > 0 && (
          <p className="rounded-md bg-warning-bg px-sm py-sm text-sm text-warning-fg">
            {unpriced.length} line{unpriced.length === 1 ? " has" : "s have"} no price. Type a figure for each —
            they would otherwise be ordered at R0.00.
          </p>
        )}

        {error && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="mt-lg flex items-center justify-between gap-sm">
          <p className="text-sm">
            <span className="text-muted-foreground">
              {lines.length === 0 ? "Nothing added yet" : `${lines.reduce((n, l) => n + l.qty, 0)} item(s) · `}
            </span>
            {lines.length > 0 && <span className="font-semibold tabular-nums text-foreground">{formatZar(totalCents)}</span>}
          </p>
          <div className="flex gap-sm">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!canSubmit || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? "Creating..." : "Create as quote"}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
