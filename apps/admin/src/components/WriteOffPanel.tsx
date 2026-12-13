import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { formatZar, parseZarToCents } from "@sammys/core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useActiveStoreId } from "../lib/useActiveStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

/** Surfaces the real Postgrest/validation reason instead of a generic "Save failed". */
function writeOffSchema(depositHeldCents: number) {
  return z.object({
    forfeitAmount: z.string().refine((value) => {
      if (value.trim() === "") return true;
      try {
        const cents = parseZarToCents(value);
        return cents >= 0 && cents <= depositHeldCents;
      } catch {
        return false;
      }
    }, `Enter a rand amount from 0 up to the ${formatZar(depositHeldCents)} currently held, or leave blank to forfeit nothing`),
    reason: z.string().trim().min(1, "A reason is required — this closes the hire and can forfeit real money"),
  });
}
type WriteOffValues = z.infer<ReturnType<typeof writeOffSchema>>;

/**
 * Closes out a hire manually. OQ24 (docs/OPEN_QUESTIONS.md) leaves *when* a deposit
 * is forfeited genuinely open — there is no policy to compute from, so this never
 * guesses an amount. The manager enters exactly what is being forfeited (0 is valid:
 * closing out with nothing kept) and why, every time.
 *
 * Writes, in order: a `deposit_ledger` row (`event: 'forfeited'`) only when the
 * amount is > 0 — the table's own check constraint forbids a zero-amount row — an
 * `audit_log` row carrying the reason regardless of amount (the durable trail for a
 * $0 close-out, mirroring apps/pos/lib/checkout/refundTransaction.ts's shape), and
 * the `hire_agreements` status flip to `written_off`.
 */
export function WriteOffPanel({
  hireAgreementId,
  depositHeldCents,
  onDone,
}: {
  readonly hireAgreementId: string;
  readonly depositHeldCents: number;
  readonly onDone: () => void | Promise<void>;
}) {
  const storeId = useActiveStoreId();
  const [open, setOpen] = useState(false);
  const schema = writeOffSchema(depositHeldCents);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<WriteOffValues>({ resolver: zodResolver(schema), defaultValues: { forfeitAmount: "", reason: "" } });

  const writeOff = useMutation({
    mutationFn: async (values: WriteOffValues) => {
      if (!storeId) throw new Error("No store scope on this session");
      const forfeitCents = values.forfeitAmount.trim() === "" ? 0 : parseZarToCents(values.forfeitAmount);
      const occurredAt = new Date().toISOString();
      const reason = values.reason.trim();

      // No DB transaction wraps these three writes — a failure partway
      // through leaves a real partial state (money forfeited but the
      // agreement not closed, or closed but with no audit trail). Not
      // rolled back (that needs a Postgres RPC function, out of scope
      // here), but the error message says exactly what already happened.
      if (forfeitCents > 0) {
        const { error } = await supabase.from("deposit_ledger").insert({
          store_id: storeId,
          hire_agreement_id: hireAgreementId,
          event: "forfeited",
          amount_cents: forfeitCents,
          note: reason,
          occurred_at: occurredAt,
        });
        if (error) throw new Error(`Could not record the forfeited deposit: ${error.message}`);
      }

      const { error: auditError } = await supabase.from("audit_log").insert({
        store_id: storeId,
        action: "hire_write_off",
        entity_table: "hire_agreements",
        entity_id: hireAgreementId,
        reason,
        after_value: { status: "written_off", forfeited_cents: forfeitCents },
        occurred_at: occurredAt,
      });
      if (auditError) {
        throw new Error(
          (forfeitCents > 0 ? `${formatZar(forfeitCents)} was forfeited, but the ` : "The ") +
            `audit log entry failed and the hire wasn't closed — check manually: ${auditError.message}`,
        );
      }

      const { error: agreementError } = await supabase
        .from("hire_agreements")
        .update({ status: "written_off", closed_at: occurredAt })
        .eq("id", hireAgreementId);
      if (agreementError) {
        throw new Error(
          (forfeitCents > 0 ? `${formatZar(forfeitCents)} was forfeited, but ` : "") +
            `closing the hire failed — check agreement manually: ${agreementError.message}`,
        );
      }
    },
    onSuccess: async () => {
      setOpen(false);
      await onDone();
    },
  });

  if (!open) {
    return (
      <div className="border-t border-border pt-lg">
        <Button variant="outline" className="border-danger-border text-danger-fg hover:bg-danger-bg" onClick={() => setOpen(true)}>
          Write off / close out this hire
        </Button>
      </div>
    );
  }

  return (
    <div className="border-t border-border pt-lg">
      <h3 className="text-sm font-semibold text-foreground">Write off this hire</h3>
      <p className="mt-xs text-sm text-muted-foreground">
        Closes the agreement immediately. There is no automatic forfeiture policy (OQ24) — enter exactly
        what is being kept from the {formatZar(depositHeldCents)} currently held, or leave it blank to
        forfeit nothing.
      </p>
      <form onSubmit={handleSubmit((values) => writeOff.mutate(values))} noValidate className="mt-md grid grid-cols-2 gap-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="forfeitAmount">
            Forfeit amount (R)
          </label>
          <Input id="forfeitAmount" placeholder="0.00" className="mt-xs" {...register("forfeitAmount")} />
          {errors.forfeitAmount && <p className="mt-xs text-sm text-danger-fg">{errors.forfeitAmount.message}</p>}
        </div>
        <div className="col-span-2">
          <label className="block text-sm font-medium text-foreground" htmlFor="reason">
            Reason (required)
          </label>
          <Textarea id="reason" rows={2} className="mt-xs" {...register("reason")} />
          {errors.reason && <p className="mt-xs text-sm text-danger-fg">{errors.reason.message}</p>}
        </div>

        {writeOff.isError && <p className="col-span-2 text-sm text-danger-fg">{errorMessage(writeOff.error)}</p>}

        <div className="col-span-2 flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive" disabled={writeOff.isPending}>
            {writeOff.isPending ? "Saving..." : "Write off hire"}
          </Button>
        </div>
      </form>
    </div>
  );
}
