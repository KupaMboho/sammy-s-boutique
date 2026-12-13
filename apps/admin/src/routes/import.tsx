import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import {
  type ImportPlan,
  type PlannedRow,
  IMPORT_TEMPLATES,
  type ImportTemplate,
  blankTemplateCsv,
  exampleCsv,
  exportCsv,
  formatImportErrors,
  parseCsv,
  planImport,
  templateNotes,
} from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PriceCell } from "../components/PriceCell";
import { useActiveStoreId } from "../lib/useActiveStore";
import { adapterFor } from "../lib/catalogueImport";
import { errorMessage } from "../lib/errorMessage";

export const Route = createFileRoute("/import")({
  component: ImportPage,
});

function download(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function ImportPage() {
  const storeId = useActiveStoreId();
  const queryClient = useQueryClient();
  const [template, setTemplate] = useState<ImportTemplate>(IMPORT_TEMPLATES[0]!);
  const [fileName, setFileName] = useState<string | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [applied, setApplied] = useState<string | null>(null);

  const reset = (): void => {
    setPlan(null);
    setFileName(null);
    setParseError(null);
    setApplied(null);
  };

  /** The dry run. Nothing is written here — this only works out what would be. */
  const dryRun = useMutation({
    mutationFn: async (file: File) => {
      if (!storeId) throw new Error("No branch scope on this session");
      const text = await file.text();
      const parsed = parseCsv(text);
      const existing = await adapterFor(template.entity).loadExisting(storeId);
      return planImport({ template, parsed, existing });
    },
    onSuccess: (result) => {
      setPlan(result);
      setParseError(null);
    },
    onError: (error) => {
      setPlan(null);
      setParseError(errorMessage(error, "Could not read the file"));
    },
  });

  const apply = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("No branch scope on this session");
      if (plan === null) throw new Error("Run the check first");
      if (!plan.applicable) throw new Error("This file has errors and cannot be applied");
      return adapterFor(template.entity).apply(plan, storeId);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries();
      const parts = [
        result.created > 0 ? `${result.created} created` : null,
        result.updated > 0 ? `${result.updated} updated` : null,
      ].filter((part) => part !== null);
      setApplied(
        [parts.length === 0 ? "Nothing needed changing." : `${parts.join(", ")}.`, ...result.warnings].join(" "),
      );
      setPlan(null);
      setFileName(null);
    },
  });

  const exportCurrent = useMutation({
    mutationFn: async () => {
      if (!storeId) throw new Error("No branch scope on this session");
      const existing = await adapterFor(template.entity).loadExisting(storeId);
      download(`sammys-${template.entity}.csv`, exportCsv(template, existing.map((row) => row.values)));
    },
  });

  const notes = useMemo(() => templateNotes(template), [template]);

  return (
    <div>
      <PageHeader
        title="Import and export"
        description="Every import is checked first and shows you exactly what it would change. Nothing is written until you say so, and a file with any error is refused whole rather than applied halfway."
      />

      <div className="mb-md flex flex-wrap gap-xs">
        {IMPORT_TEMPLATES.map((option) => (
          <Button
            key={option.entity}
            variant={option.entity === template.entity ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setTemplate(option);
              reset();
            }}
          >
            {option.title}
          </Button>
        ))}
      </div>

      <Card className="mb-md p-md">
        <h2 className="text-base font-semibold text-foreground">{template.title}</h2>
        <p className="mt-xs text-sm text-muted-foreground">{template.description}</p>

        <details className="mt-sm">
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            Columns and what they mean
          </summary>
          <ul className="mt-sm space-y-xs text-xs text-muted-foreground">
            {notes.slice(1).map((note) => (
              <li key={note}>{note}</li>
            ))}
            <li className="pt-xs font-medium text-foreground">
              Rows are matched on {template.naturalKeys.map((key) => key.join(" + ")).join(", or ")}.
            </li>
          </ul>
        </details>

        <div className="mt-md flex flex-wrap gap-sm">
          <Button variant="outline" size="sm" onClick={() => download(`sammys-${template.entity}-template.csv`, blankTemplateCsv(template))}>
            Blank template
          </Button>
          <Button variant="outline" size="sm" onClick={() => download(`sammys-${template.entity}-example.csv`, exampleCsv(template))}>
            Worked example
          </Button>
          <Button variant="outline" size="sm" onClick={() => exportCurrent.mutate()} disabled={exportCurrent.isPending}>
            {exportCurrent.isPending ? "Exporting..." : "Export what's here now"}
          </Button>
        </div>
        {exportCurrent.isError && (
          <p className="mt-sm text-sm text-danger-fg">{errorMessage(exportCurrent.error, "Export failed")}</p>
        )}
      </Card>

      <Card className="mb-md p-md">
        <label className="block text-sm font-medium text-foreground" htmlFor="csv-file">
          Choose a CSV to check
        </label>
        <input
          id="csv-file"
          type="file"
          accept=".csv,text/csv"
          className="mt-xs block w-full text-sm text-muted-foreground file:mr-sm file:rounded-md file:border file:border-border file:bg-muted file:px-sm file:py-xs file:text-sm file:text-foreground"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file === undefined) return;
            setApplied(null);
            setFileName(file.name);
            dryRun.mutate(file);
          }}
        />
        {dryRun.isPending && <p className="mt-sm text-sm text-muted-foreground">Checking {fileName}...</p>}
        {parseError !== null && <p className="mt-sm text-sm text-danger-fg">{parseError}</p>}
      </Card>

      {applied !== null && (
        <p className="mb-md rounded-md bg-success-bg px-sm py-sm text-sm text-success-fg">{applied}</p>
      )}

      {plan !== null && (
        <PlanView
          plan={plan}
          template={template}
          fileName={fileName}
          applying={apply.isPending}
          applyError={apply.isError ? errorMessage(apply.error, "The import failed") : null}
          onApply={() => apply.mutate()}
          onCancel={reset}
        />
      )}
    </div>
  );
}

const OUTCOME_BADGE: Record<string, { label: string; variant: "success" | "info" | "secondary" | "destructive" | "warning" }> = {
  create: { label: "New", variant: "success" },
  update: { label: "Changed", variant: "info" },
  no_change: { label: "No change", variant: "secondary" },
  error: { label: "Error", variant: "destructive" },
  superseded: { label: "Replaced below", variant: "warning" },
};

function PlanView({
  plan,
  template,
  fileName,
  applying,
  applyError,
  onApply,
  onCancel,
}: {
  readonly plan: ImportPlan;
  readonly template: ImportTemplate;
  readonly fileName: string | null;
  readonly applying: boolean;
  readonly applyError: string | null;
  readonly onApply: () => void;
  readonly onCancel: () => void;
}) {
  const [showUnchanged, setShowUnchanged] = useState(false);

  const rows = useMemo(
    () => (showUnchanged ? plan.rows : plan.rows.filter((row) => row.outcome !== "no_change")),
    [plan.rows, showUnchanged],
  );

  const moneyColumns = useMemo(
    () => new Set(template.columns.filter((column) => column.type === "money").map((column) => column.name)),
    [template],
  );

  return (
    <Card className="p-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            What {fileName ?? "this file"} would do
          </h2>
          <p className="mt-xs text-sm text-muted-foreground">
            {plan.summary.create} new · {plan.summary.update} changed · {plan.summary.noChange} unchanged
            {plan.summary.error > 0 && ` · ${plan.summary.error} with errors`}
            {plan.summary.superseded > 0 && ` · ${plan.summary.superseded} replaced by a later row`}
          </p>
        </div>
        <label className="flex items-center gap-xs text-sm text-muted-foreground">
          <input
            type="checkbox"
            className="accent-primary"
            checked={showUnchanged}
            onChange={(event) => setShowUnchanged(event.target.checked)}
          />
          Show unchanged rows
        </label>
      </div>

      {plan.fileErrors.length > 0 && (
        <div className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          <p className="font-medium">This file cannot be used as it is:</p>
          <ul className="mt-xs list-inside list-disc space-y-xs">
            {plan.fileErrors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      {plan.ignoredColumns.length > 0 && (
        <p className="mt-md rounded-md bg-info-bg px-sm py-sm text-xs text-info-fg">
          {plan.ignoredColumns.join(", ")} {plan.ignoredColumns.length === 1 ? "is" : "are"} read-only — shown
          for reference in an export and ignored here.
        </p>
      )}

      {!plan.applicable && plan.summary.error > 0 && (
        <p className="mt-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          {plan.summary.error} row{plan.summary.error === 1 ? "" : "s"} could not be read, so nothing will be
          written — not even the rows that are fine. Fix the file and check it again.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => download("import-errors.txt", formatImportErrors(plan))}
          >
            Download the error list
          </button>
        </p>
      )}

      <div className="mt-md max-h-[28rem] overflow-auto rounded-md border border-border">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-muted text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-sm py-xs">Line</th>
              <th className="px-sm py-xs">Outcome</th>
              <th className="px-sm py-xs">Row</th>
              <th className="px-sm py-xs">What changes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <PlanRow key={`${row.lineNumber}`} row={row} moneyColumns={moneyColumns} />
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-sm py-lg text-center text-sm text-muted-foreground">
                  Every row in the file matches what is already here.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {applyError !== null && <p className="mt-md text-sm text-danger-fg">{applyError}</p>}

      <div className="mt-md flex justify-end gap-sm">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          onClick={onApply}
          disabled={!plan.applicable || applying || plan.summary.create + plan.summary.update === 0}
        >
          {applying
            ? "Applying..."
            : `Apply ${plan.summary.create + plan.summary.update} change${plan.summary.create + plan.summary.update === 1 ? "" : "s"}`}
        </Button>
      </div>
    </Card>
  );
}

function PlanRow({
  row,
  moneyColumns,
}: {
  readonly row: PlannedRow;
  readonly moneyColumns: ReadonlySet<string>;
}) {
  const badge = OUTCOME_BADGE[row.outcome] ?? { label: row.outcome, variant: "secondary" as const };

  return (
    <tr className="border-t border-border align-top">
      <td className="px-sm py-xs tabular-nums text-muted-foreground">{row.lineNumber}</td>
      <td className="px-sm py-xs">
        <Badge variant={badge.variant}>{badge.label}</Badge>
      </td>
      <td className="px-sm py-xs text-foreground">
        {row.key ?? <span className="text-muted-foreground">could not be identified</span>}
        {row.keyColumns !== null && (
          <span className="ml-xs text-xs text-muted-foreground">matched on {row.keyColumns.join(" + ")}</span>
        )}
      </td>
      <td className="px-sm py-xs">
        {row.errors.length > 0 && (
          <ul className="space-y-xs text-danger-fg">
            {row.errors.map((error) => (
              <li key={`${error.column ?? "row"}-${error.message}`}>
                {error.column !== null && <span className="font-medium">{error.column} </span>}
                {error.message}
              </li>
            ))}
          </ul>
        )}
        {row.changes.length > 0 && (
          <ul className="space-y-xs">
            {row.changes.map((change) => (
              <li key={change.column} className="flex flex-wrap items-center gap-xs">
                <span className="text-xs font-medium text-muted-foreground">{change.column}</span>
                <FieldValue value={change.from} isMoney={moneyColumns.has(change.column)} />
                <span className="text-muted-foreground">→</span>
                <FieldValue value={change.to} isMoney={moneyColumns.has(change.column)} />
              </li>
            ))}
          </ul>
        )}
        {row.outcome === "create" && <span className="text-muted-foreground">Will be added.</span>}
        {row.outcome === "no_change" && <span className="text-muted-foreground">Nothing.</span>}
        {row.outcome === "superseded" && (
          <span className="text-muted-foreground">
            A later row in the file has the same key, so that one is used instead.
          </span>
        )}
      </td>
    </tr>
  );
}

/**
 * A single value in the diff.
 *
 * Money goes through PriceCell so an empty price and a price of zero look
 * different here too — the diff is exactly where confusing them is most
 * expensive, because this is the screen someone reads before agreeing to write.
 */
function FieldValue({ value, isMoney }: { readonly value: unknown; readonly isMoney: boolean }) {
  if (isMoney && (typeof value === "number" || value === null)) {
    return <PriceCell cents={value} fallsBackTo="next level down" />;
  }
  if (value === null) return <span className="text-muted-foreground">— not set</span>;
  if (typeof value === "boolean") return <span className="text-foreground">{value ? "yes" : "no"}</span>;
  return <span className="text-foreground">{String(value)}</span>;
}
