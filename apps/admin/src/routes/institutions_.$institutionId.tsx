import { useMemo, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
import { supabase } from "../lib/supabase";
import { errorMessage } from "../lib/errorMessage";

export const Route = createFileRoute("/institutions_/$institutionId")({
  component: InstitutionDetailPage,
});

interface Institution {
  id: string;
  name: string;
  short_name: string | null;
}

interface Faculty {
  id: string;
  institution_id: string;
  name: string;
  colour_name: string | null;
  colour_hex: string | null;
  notes: string | null;
  is_active: boolean;
}

interface RegaliaSpec {
  id: string;
  institution_id: string;
  academic_level: string | null;
  garment_type: string | null;
  qualification_code: string | null;
  spec_text: string;
  colour_codes: string | null;
  source: string | null;
}

function InstitutionDetailPage() {
  const { institutionId } = Route.useParams();
  const queryClient = useQueryClient();

  const institution = useQuery({
    queryKey: ["institution", institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institutions")
        .select("id, name, short_name")
        .eq("id", institutionId)
        .single();
      if (error) throw error;
      return data as Institution;
    },
  });

  const faculties = useQuery({
    queryKey: ["faculties", institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("faculties")
        .select("id, institution_id, name, colour_name, colour_hex, notes, is_active")
        .eq("institution_id", institutionId)
        .order("name");
      if (error) throw error;
      return data as Faculty[];
    },
  });

  const specs = useQuery({
    queryKey: ["regalia-specs", institutionId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("institution_regalia_specs")
        .select("id, institution_id, academic_level, garment_type, qualification_code, spec_text, colour_codes, source")
        .eq("institution_id", institutionId)
        .order("academic_level", { nullsFirst: false });
      if (error) throw error;
      return data as RegaliaSpec[];
    },
  });

  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: ["faculties"] });
    await queryClient.invalidateQueries({ queryKey: ["faculty-counts"] });
    await queryClient.invalidateQueries({ queryKey: ["regalia-specs"] });
  };

  return (
    <div>
      <PageHeader
        title={institution.data?.name ?? "Institution"}
        description="Faculty colours and regalia specifications. Both are read-only reference at the till — staff look them up, they do not edit them there."
        actions={
          <Link to="/institutions">
            <Button variant="ghost">Back to institutions</Button>
          </Link>
        }
      />

      {institution.isError && (
        <p className="text-sm text-danger-fg">{errorMessage(institution.error, "Failed to load the institution")}</p>
      )}

      <FacultiesSection
        institutionId={institutionId}
        faculties={faculties.data ?? []}
        loading={faculties.isPending}
        error={faculties.isError ? errorMessage(faculties.error, "Failed to load faculties") : null}
        onChanged={invalidate}
      />

      <SpecsSection
        institutionId={institutionId}
        specs={specs.data ?? []}
        loading={specs.isPending}
        error={specs.isError ? errorMessage(specs.error, "Failed to load regalia specifications") : null}
        onChanged={invalidate}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Faculties
// ---------------------------------------------------------------------------

function FacultiesSection({
  institutionId,
  faculties,
  loading,
  error,
  onChanged,
}: {
  readonly institutionId: string;
  readonly faculties: readonly Faculty[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<Faculty | "new" | null>(null);
  const [pasting, setPasting] = useState(false);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: deleteError } = await supabase.from("faculties").delete().eq("id", id);
      if (deleteError) throw deleteError;
    },
    onSuccess: onChanged,
  });

  return (
    <section className="mb-lg">
      <div className="mb-sm flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Faculty colours</h2>
        <div className="flex gap-sm">
          <Button variant="ghost" onClick={() => setPasting(true)}>
            Paste a list
          </Button>
          <Button onClick={() => setEditing("new")}>Add faculty</Button>
        </div>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {error && <p className="text-sm text-danger-fg">{error}</p>}

      {!loading && faculties.length === 0 && (
        <EmptyState
          title="No faculty colours captured"
          description="Until these are entered, staff choosing a hood at the till have no colour to read and must type one in by hand. Paste the institution's list to fill them in at once."
          action={<Button onClick={() => setPasting(true)}>Paste a list</Button>}
        />
      )}

      {faculties.length > 0 && (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-md py-sm">Faculty</th>
                <th className="px-md py-sm">Colour</th>
                <th className="px-md py-sm text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {faculties.map((faculty) => (
                <tr key={faculty.id} className="border-t border-border">
                  <td className="px-md py-sm text-foreground">{faculty.name}</td>
                  <td className="px-md py-sm">
                    <span className="flex items-center gap-sm">
                      {/* The swatch is decoration. The colour NAME is what the
                          supplier works from, so it is the text and the hex is
                          only a hint beside it. */}
                      {faculty.colour_hex !== null && (
                        <span
                          className="inline-block h-4 w-4 shrink-0 rounded-full border border-border"
                          style={{ backgroundColor: faculty.colour_hex }}
                          aria-hidden="true"
                        />
                      )}
                      <span className={faculty.colour_name === null ? "text-muted-foreground" : "text-foreground"}>
                        {faculty.colour_name ?? "— not captured"}
                      </span>
                    </span>
                  </td>
                  <td className="px-md py-sm text-right">
                    <Button variant="link" size="sm" onClick={() => setEditing(faculty)}>
                      Edit
                    </Button>
                    <Button
                      variant="link"
                      size="sm"
                      className="text-danger-fg"
                      onClick={() => {
                        if (confirm(`Remove "${faculty.name}"?`)) remove.mutate(faculty.id);
                      }}
                    >
                      Remove
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {editing && (
        <FacultyModal
          institutionId={institutionId}
          faculty={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
        />
      )}

      {pasting && (
        <PasteFacultiesModal
          institutionId={institutionId}
          existing={faculties}
          onClose={() => setPasting(false)}
          onSaved={async () => {
            setPasting(false);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}

function FacultyModal({
  institutionId,
  faculty,
  onClose,
  onSaved,
}: {
  readonly institutionId: string;
  readonly faculty: Faculty | null;
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(faculty?.name ?? "");
  const [colourName, setColourName] = useState(faculty?.colour_name ?? "");
  const [colourHex, setColourHex] = useState(faculty?.colour_hex ?? "");

  const hexIsValid = colourHex.trim() === "" || /^#[0-9A-Fa-f]{6}$/.test(colourHex.trim());

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        institution_id: institutionId,
        name: name.trim(),
        colour_name: colourName.trim() === "" ? null : colourName.trim(),
        colour_hex: colourHex.trim() === "" ? null : colourHex.trim(),
      };
      const { error } = faculty
        ? await supabase.from("faculties").update(payload).eq("id", faculty.id)
        : await supabase.from("faculties").insert(payload);
      if (error) throw error;
    },
    onSuccess: onSaved,
  });

  return (
    <Modal title={faculty ? "Edit faculty" : "Add faculty"} onClose={onClose}>
      <div className="space-y-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="faculty-name">
            Faculty name
          </label>
          <Input id="faculty-name" autoFocus className="mt-xs" value={name} onChange={(e) => setName(e.target.value)} />
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="colour-name">
            Colour name
          </label>
          <Input
            id="colour-name"
            className="mt-xs"
            placeholder="Adonis Blue"
            value={colourName}
            onChange={(e) => setColourName(e.target.value)}
          />
          <p className="mt-xs text-xs text-muted-foreground">
            As the supplier writes it. This is the authoritative value — the swatch below is only a hint.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="colour-hex">
            Swatch (optional)
          </label>
          <div className="mt-xs flex items-center gap-sm">
            <Input
              id="colour-hex"
              placeholder="#1B4F9C"
              value={colourHex}
              onChange={(e) => setColourHex(e.target.value)}
            />
            {hexIsValid && colourHex.trim() !== "" && (
              <span
                className="inline-block h-8 w-8 shrink-0 rounded-md border border-border"
                style={{ backgroundColor: colourHex.trim() }}
                aria-hidden="true"
              />
            )}
          </div>
          <p className="mt-xs text-xs text-muted-foreground">
            Leave this blank rather than guessing. Trade colour names have no agreed hex, and a wrong swatch
            is worse than none.
          </p>
          {!hexIsValid && <p className="mt-xs text-sm text-danger-fg">Use the form #RRGGBB, or leave it empty.</p>}
        </div>

        {save.isError && <p className="text-sm text-danger-fg">{errorMessage(save.error, "Save failed")}</p>}

        <div className="flex justify-end gap-sm">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={name.trim() === "" || !hexIsValid || save.isPending}>
            {save.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Bulk paste, because a faculty list arrives as a block of text off a sheet and
 * typing thirty of them one modal at a time is how they end up not entered.
 *
 * Deliberately forgiving about the separator (tab, comma or a run of spaces)
 * and deliberately strict about what it does with the result: it shows exactly
 * what it parsed before writing anything.
 */
function PasteFacultiesModal({
  institutionId,
  existing,
  onClose,
  onSaved,
}: {
  readonly institutionId: string;
  readonly existing: readonly Faculty[];
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void>;
}) {
  const [text, setText] = useState("");

  const parsed = useMemo(() => {
    const known = new Set(existing.map((row) => row.name.trim().toLowerCase()));
    const seen = new Set<string>();
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map((line) => {
        const [rawName = "", rawColour = ""] = line.split(/\t|,|\s{2,}/, 2);
        const name = rawName.trim();
        const colour = rawColour.trim();
        const key = name.toLowerCase();
        const duplicateInPaste = seen.has(key);
        seen.add(key);
        return { name, colour, alreadyExists: known.has(key), duplicateInPaste };
      })
      .filter((row) => row.name !== "");
  }, [text, existing]);

  const toCreate = parsed.filter((row) => !row.alreadyExists && !row.duplicateInPaste);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("faculties").insert(
        toCreate.map((row) => ({
          institution_id: institutionId,
          name: row.name,
          colour_name: row.colour === "" ? null : row.colour,
        })),
      );
      if (error) throw error;
    },
    onSuccess: onSaved,
  });

  return (
    <Modal title="Paste a faculty list" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        One faculty per line. Put the colour after a tab, a comma or two spaces — for example{" "}
        <code className="rounded bg-muted px-xs">Commerce, Adonis Blue</code>. The colour is optional.
      </p>

      <Textarea
        className="mt-md h-40 font-mono text-xs"
        placeholder={"Commerce, Adonis Blue\nEngineering, Honeybird Blue\nHumanities"}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />

      {parsed.length > 0 && (
        <div className="mt-md max-h-48 overflow-y-auto rounded-md border border-border text-sm">
          {parsed.map((row, index) => (
            <div key={`${row.name}-${index}`} className="flex items-center justify-between border-b border-border px-sm py-xs last:border-b-0">
              <span className="text-foreground">
                {row.name}
                {row.colour !== "" && <span className="ml-sm text-muted-foreground">{row.colour}</span>}
              </span>
              {row.alreadyExists && <span className="text-xs text-muted-foreground">already listed — skipped</span>}
              {row.duplicateInPaste && !row.alreadyExists && (
                <span className="text-xs text-muted-foreground">repeated above — skipped</span>
              )}
            </div>
          ))}
        </div>
      )}

      {save.isError && <p className="mt-md text-sm text-danger-fg">{errorMessage(save.error, "Save failed")}</p>}

      <div className="mt-lg flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {toCreate.length === 0 ? "Nothing new to add." : `${toCreate.length} to add.`}
        </p>
        <div className="flex gap-sm">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={toCreate.length === 0 || save.isPending}>
            {save.isPending ? "Adding..." : `Add ${toCreate.length}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Regalia specifications
// ---------------------------------------------------------------------------

function SpecsSection({
  institutionId,
  specs,
  loading,
  error,
  onChanged,
}: {
  readonly institutionId: string;
  readonly specs: readonly RegaliaSpec[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<RegaliaSpec | "new" | null>(null);

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error: deleteError } = await supabase.from("institution_regalia_specs").delete().eq("id", id);
      if (deleteError) throw deleteError;
    },
    onSuccess: onChanged,
  });

  const grouped = useMemo(() => {
    const byLevel = new Map<string, RegaliaSpec[]>();
    for (const spec of specs) {
      const key = spec.academic_level ?? "Not tied to a level";
      byLevel.set(key, [...(byLevel.get(key) ?? []), spec]);
    }
    return [...byLevel.entries()];
  }, [specs]);

  return (
    <section>
      <div className="mb-sm flex items-center justify-between">
        <h2 className="text-lg font-semibold text-foreground">Regalia specifications</h2>
        <Button onClick={() => setEditing("new")}>Add specification</Button>
      </div>

      {loading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {error && <p className="text-sm text-danger-fg">{error}</p>}

      {!loading && specs.length === 0 && (
        <EmptyState
          title="No specifications captured"
          description="These are the descriptions staff currently read off a photocopied sheet — what a given qualification's gown, hood and cap look like. Nothing parses them; they are shown as-is at the till."
          action={<Button onClick={() => setEditing("new")}>Add the first one</Button>}
        />
      )}

      {grouped.map(([level, rows]) => (
        <Card key={level} className="mb-md p-md">
          <h3 className="mb-sm text-sm font-semibold uppercase tracking-wide text-muted-foreground">{level}</h3>
          <ul className="space-y-sm">
            {rows.map((spec) => (
              <li key={spec.id} className="flex items-start justify-between gap-md border-t border-border pt-sm first:border-t-0 first:pt-0">
                <div className="min-w-0">
                  <p className="whitespace-pre-wrap text-sm text-foreground">{spec.spec_text}</p>
                  <p className="mt-xs text-xs text-muted-foreground">
                    {[spec.garment_type, spec.qualification_code, spec.colour_codes, spec.source]
                      .filter((part) => part !== null && part !== "")
                      .join(" · ")}
                  </p>
                </div>
                <div className="shrink-0">
                  <Button variant="link" size="sm" onClick={() => setEditing(spec)}>
                    Edit
                  </Button>
                  <Button
                    variant="link"
                    size="sm"
                    className="text-danger-fg"
                    onClick={() => {
                      if (confirm("Remove this specification?")) remove.mutate(spec.id);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {editing && (
        <SpecModal
          institutionId={institutionId}
          spec={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}

function SpecModal({
  institutionId,
  spec,
  onClose,
  onSaved,
}: {
  readonly institutionId: string;
  readonly spec: RegaliaSpec | null;
  readonly onClose: () => void;
  readonly onSaved: () => Promise<void>;
}) {
  const [level, setLevel] = useState(spec?.academic_level ?? "");
  const [garmentType, setGarmentType] = useState(spec?.garment_type ?? "");
  const [code, setCode] = useState(spec?.qualification_code ?? "");
  const [text, setText] = useState(spec?.spec_text ?? "");
  const [colourCodes, setColourCodes] = useState(spec?.colour_codes ?? "");
  const [source, setSource] = useState(spec?.source ?? "");

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        institution_id: institutionId,
        academic_level: level.trim() === "" ? null : level.trim(),
        garment_type: garmentType.trim() === "" ? null : garmentType.trim(),
        qualification_code: code.trim() === "" ? null : code.trim(),
        spec_text: text.trim(),
        colour_codes: colourCodes.trim() === "" ? null : colourCodes.trim(),
        source: source.trim() === "" ? null : source.trim(),
      };
      const { error } = spec
        ? await supabase.from("institution_regalia_specs").update(payload).eq("id", spec.id)
        : await supabase.from("institution_regalia_specs").insert(payload);
      if (error) throw error;
    },
    onSuccess: onSaved,
  });

  return (
    <Modal title={spec ? "Edit specification" : "Add specification"} onClose={onClose}>
      <div className="space-y-md">
        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="spec-level">
              Academic level
            </label>
            <Input
              id="spec-level"
              className="mt-xs"
              placeholder="Bachelor"
              value={level}
              onChange={(e) => setLevel(e.target.value)}
            />
            <p className="mt-xs text-xs text-muted-foreground">Worded as this institution words it.</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="spec-garment">
              Garment
            </label>
            <Input
              id="spec-garment"
              className="mt-xs"
              placeholder="hood"
              value={garmentType}
              onChange={(e) => setGarmentType(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="spec-code">
            Qualification code
          </label>
          <Input id="spec-code" className="mt-xs" value={code} onChange={(e) => setCode(e.target.value)} />
          <p className="mt-xs text-xs text-muted-foreground">
            Some institutions key their specs by code instead of by level. Leave blank if this one does not.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="spec-text">
            Specification
          </label>
          <Textarea
            id="spec-text"
            className="mt-xs h-28"
            placeholder="Black gown, hood lined in faculty colour, black mortarboard with black tassel."
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-2 gap-md">
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="spec-colours">
              Colour codes
            </label>
            <Input
              id="spec-colours"
              className="mt-xs"
              value={colourCodes}
              onChange={(e) => setColourCodes(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground" htmlFor="spec-source">
              Source
            </label>
            <Input
              id="spec-source"
              className="mt-xs"
              placeholder="Wits regalia sheet"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
          </div>
        </div>

        {save.isError && <p className="text-sm text-danger-fg">{errorMessage(save.error, "Save failed")}</p>}

        <div className="flex justify-end gap-sm">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate()} disabled={text.trim() === "" || save.isPending}>
            {save.isPending ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
