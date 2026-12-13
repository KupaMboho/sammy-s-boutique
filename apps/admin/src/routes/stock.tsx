import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link } from "@tanstack/react-router";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useActiveStoreId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/stock")({
  component: StockPage,
});

interface StockRow {
  id: string;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  fabric: string | null;
  colour: string | null;
  products: { name: string } | null;
  stock_levels: { qty_on_hand: number; qty_on_hire: number; qty_reserved: number; qty_available: number }[];
}

function variantLabel(row: Pick<StockRow, "products" | "size" | "type" | "academic_level" | "colour" | "fabric">): string {
  const parts = [row.products?.name, row.size, row.type, row.academic_level, row.colour, row.fabric].filter(Boolean);
  return parts.join(" — ") || "Unnamed variant";
}

const receiveSchema = z.object({
  variantId: z.string().min(1, "Choose a variant"),
  qty: z.string().refine((v) => /^\d+$/.test(v) && Number(v) > 0, "Enter a positive whole number"),
  note: z.string(),
});
type ReceiveValues = z.infer<typeof receiveSchema>;

const adjustSchema = z.object({
  qty: z
    .string()
    .refine((v) => /^-?\d+$/.test(v) && Number(v) !== 0, "Enter a non-zero whole number (+ or -)"),
  note: z.string().trim().min(1, "A reason is required for every adjustment"),
});
type AdjustValues = z.infer<typeof adjustSchema>;

function StockPage() {
  const storeId = useActiveStoreId();
  const queryClient = useQueryClient();
  const [receiving, setReceiving] = useState(false);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);

  // stock_levels is per-branch and product_variants is not, so the embedded
  // rows come back one per branch. Filtering here — and summing rather than
  // taking `[0]` below — is what makes this table show the branch named in the
  // top bar instead of whichever branch Postgres returned first.
  const stock = useQuery({
    queryKey: ["stock_levels", storeId],
    queryFn: async () => {
      let query = supabase
        .from("product_variants")
        .select(
          "id, size, type, academic_level, colour, fabric, products(name), stock_levels(qty_on_hand, qty_on_hire, qty_reserved, qty_available)",
        )
        .eq("is_active", true)
        .order("size");
      if (storeId !== null) query = query.eq("stock_levels.store_id", storeId);
      const { data, error } = await query;
      if (error) throw error;
      return data as unknown as StockRow[];
    },
  });

  const variantOptions = useQuery({
    queryKey: ["product_variants", "options"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("product_variants")
        .select("id, size, type, academic_level, colour, fabric, products(name)")
        .eq("is_active", true);
      if (error) throw error;
      return data as unknown as StockRow[];
    },
    enabled: receiving,
  });

  const writeMovement = useMutation({
    mutationFn: async (movement: { variantId: string; reason: "received" | "adjustment"; qtyDelta: number; note: string }) => {
      if (!storeId) throw new Error("No store scope on this session");
      const { error } = await supabase.from("stock_movements").insert({
        store_id: storeId,
        variant_id: movement.variantId,
        reason: movement.reason,
        qty_delta: movement.qtyDelta,
        note: movement.note.trim() || null,
        occurred_at: new Date().toISOString(),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["stock_levels"] });
      setReceiving(false);
      setAdjustingId(null);
    },
  });

  const adjustingRow = stock.data?.find((row) => row.id === adjustingId) ?? null;

  return (
    <div>
      <PageHeader
        title="Stock"
        description="Levels are derived from an append-only movement ledger — never edited directly (CLAUDE.md rule 4)."
        actions={<Button onClick={() => setReceiving(true)}>Receive stock</Button>}
      />

      {stock.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {stock.isError && (
        <p className="text-sm text-danger-fg">{stock.error instanceof Error ? stock.error.message : "Failed to load stock levels"}</p>
      )}

      {stock.isSuccess && stock.data.length === 0 && (
        <EmptyState
          title="No variants to show stock for"
          description="Add products and variants first — stock levels track against a specific variant (e.g. Bachelor Gown, Size L), never a bare product."
        />
      )}

      {stock.isSuccess && stock.data.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Variant</th>
                <th className="px-md py-sm text-right">On hand</th>
                <th className="px-md py-sm text-right">On hire</th>
                <th className="px-md py-sm text-right">Reserved</th>
                <th className="px-md py-sm text-right">Available</th>
                <th className="px-md py-sm"></th>
              </tr>
            </thead>
            <tbody>
              {stock.data.map((row) => {
                const level = row.stock_levels.reduce(
                  (acc, l) => ({
                    qty_on_hand: acc.qty_on_hand + l.qty_on_hand,
                    qty_on_hire: acc.qty_on_hire + l.qty_on_hire,
                    qty_reserved: acc.qty_reserved + l.qty_reserved,
                    qty_available: acc.qty_available + l.qty_available,
                  }),
                  { qty_on_hand: 0, qty_on_hire: 0, qty_reserved: 0, qty_available: 0 },
                );
                return (
                  <tr key={row.id} className="border-t border-border">
                    <td className="px-md py-sm text-foreground">{variantLabel(row)}</td>
                    <td className="px-md py-sm text-right tabular-nums">{level.qty_on_hand}</td>
                    <td className="px-md py-sm text-right tabular-nums">{level.qty_on_hire}</td>
                    <td className="px-md py-sm text-right tabular-nums">{level.qty_reserved}</td>
                    <td
                      className={
                        "px-md py-sm text-right tabular-nums font-medium " +
                        (level.qty_available < 0 ? "text-danger-fg" : "text-foreground")
                      }
                    >
                      {level.qty_available}
                    </td>
                    <td className="px-md py-sm text-right">
                      <Button variant="link" size="sm" onClick={() => setAdjustingId(row.id)}>
                        Adjust
                      </Button>
                      <Link
                        to="/stock/$variantId"
                        params={{ variantId: row.id }}
                        className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                      >
                        History
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {receiving && variantOptions.isSuccess && (
        <ReceiveModal
          options={variantOptions.data}
          onClose={() => setReceiving(false)}
          onSubmit={(values) =>
            writeMovement.mutate({
              variantId: values.variantId,
              reason: "received",
              qtyDelta: Number(values.qty),
              note: values.note,
            })
          }
          submitting={writeMovement.isPending}
          error={writeMovement.isError ? errorMessage(writeMovement.error) : null}
        />
      )}

      {adjustingRow && (
        <AdjustModal
          label={variantLabel(adjustingRow)}
          onClose={() => setAdjustingId(null)}
          onSubmit={(values) =>
            writeMovement.mutate({
              variantId: adjustingRow.id,
              reason: "adjustment",
              qtyDelta: Number(values.qty),
              note: values.note,
            })
          }
          submitting={writeMovement.isPending}
          error={writeMovement.isError ? errorMessage(writeMovement.error) : null}
        />
      )}

    </div>
  );
}

function ReceiveModal({
  options,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly options: readonly StockRow[];
  readonly onClose: () => void;
  readonly onSubmit: (values: ReceiveValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ReceiveValues>({ resolver: zodResolver(receiveSchema), defaultValues: { note: "" } });

  return (
    <Modal title="Receive stock" onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <label className="block text-sm font-medium text-foreground" htmlFor="variantId">
          Variant
        </label>
        <Controller
          name="variantId"
          control={control}
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="variantId" className="mt-xs">
                <SelectValue placeholder="Select a variant" />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {variantLabel(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
        {errors.variantId && <p className="mt-xs text-sm text-danger-fg">{errors.variantId.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="qty">
          Quantity received
        </label>
        <Input id="qty" inputMode="numeric" className="mt-xs" {...register("qty")} />
        {errors.qty && <p className="mt-xs text-sm text-danger-fg">{errors.qty.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="note">
          Note (optional)
        </label>
        <Input id="note" className="mt-xs" placeholder="e.g. supplier delivery note #" {...register("note")} />

        {error && <p className="mt-md text-sm text-danger-fg">{error}</p>}

        <div className="mt-lg flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Receive"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function AdjustModal({
  label,
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  readonly label: string;
  readonly onClose: () => void;
  readonly onSubmit: (values: AdjustValues) => void;
  readonly submitting: boolean;
  readonly error: string | null;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AdjustValues>({ resolver: zodResolver(adjustSchema), defaultValues: { note: "" } });

  return (
    <Modal title={`Adjust — ${label}`} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <label className="block text-sm font-medium text-foreground" htmlFor="qty">
          Adjustment (use a minus sign to reduce, e.g. -2)
        </label>
        <Input id="qty" autoFocus className="mt-xs" {...register("qty")} />
        {errors.qty && <p className="mt-xs text-sm text-danger-fg">{errors.qty.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground" htmlFor="note">
          Reason (required)
        </label>
        <Input id="note" className="mt-xs" placeholder="e.g. stocktake correction, damaged on arrival" {...register("note")} />
        {errors.note && <p className="mt-xs text-sm text-danger-fg">{errors.note.message}</p>}

        {error && <p className="mt-md text-sm text-danger-fg">{error}</p>}

        <div className="mt-lg flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving..." : "Save adjustment"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
