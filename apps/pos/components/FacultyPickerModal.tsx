import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { getDb } from "../lib/db";
import { FormScreen } from "./ListScreen";

export interface SelectedFaculty {
  readonly id: string | null;
  readonly name: string | null;
  /** The colour as it stands right now — snapshotted onto the line. */
  readonly colour: string | null;
}

interface FacultyRow {
  id: string;
  name: string;
  colour_name: string | null;
  colour_hex: string | null;
}

/**
 * Which faculty the graduate is graduating in, and therefore what colour their
 * hood is.
 *
 * The colour is filled in from the faculty and shown read-only: it is a fact
 * about the institution that the office maintains, not something to be typed
 * differently by each cashier.
 *
 * Where an institution has no faculties captured yet, a colour can be entered
 * by hand instead — refusing the sale because the office has not finished the
 * reference data would stop the counter for a reason the customer cannot see.
 * That entry is captured on the line just the same, so it is visible afterwards
 * as something to tidy up.
 */
export function FacultyPickerModal({
  institutionId,
  institutionName,
  onSelect,
  onClose,
}: {
  readonly institutionId: string;
  readonly institutionName: string;
  readonly onSelect: (faculty: SelectedFaculty) => void;
  readonly onClose: () => void;
}) {
  const [rows, setRows] = useState<readonly FacultyRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [manualColour, setManualColour] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const db = await getDb();
        const faculties = await db.getAllAsync<FacultyRow>(
          `select id, name, colour_name, colour_hex from faculties
           where institution_id = $id and is_active = 1 order by name`,
          { $id: institutionId },
        );
        if (!cancelled) setRows(faculties);
      } catch {
        if (!cancelled) setRows([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [institutionId]);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    const all = rows ?? [];
    return term === "" ? all : all.filter((row) => row.name.toLowerCase().includes(term));
  }, [rows, query]);

  const none = rows !== null && rows.length === 0;

  return (
    <FormScreen title={`Faculty — ${institutionName}`} onClose={onClose}>
      {rows === null && <Text className="text-sm text-neutral-500">Loading...</Text>}

      {none && (
        <View>
          <Text className="text-sm text-neutral-600">
            No faculty colours are recorded for {institutionName} yet. Type the colour from the printed sheet
            and it will be saved with the sale for the office to check.
          </Text>
          <TextInput
            value={manualColour}
            onChangeText={setManualColour}
            placeholder="e.g. Adonis Blue"
            autoFocus
            className="mt-md rounded-md border border-neutral-300 px-sm py-sm text-base"
            style={{ minHeight: tapTarget.web }}
          />
          <View className="mt-lg flex-row justify-end gap-sm">
            <Pressable onPress={onClose} className="rounded-md px-md py-sm" style={{ minHeight: 48, justifyContent: "center" }}>
              <Text className="text-sm text-neutral-600">Cancel</Text>
            </Pressable>
            <Pressable
              onPress={() =>
                onSelect({ id: null, name: null, colour: manualColour.trim() === "" ? null : manualColour.trim() })
              }
              disabled={manualColour.trim() === ""}
              className="rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
              style={{ minHeight: 48, justifyContent: "center", opacity: manualColour.trim() === "" ? 0.5 : 1 }}
            >
              <Text className="text-sm font-medium text-white">Use this colour</Text>
            </Pressable>
          </View>
        </View>
      )}

      {rows !== null && rows.length > 0 && (
        <>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search faculties"
            autoFocus
            className="rounded-md border border-neutral-300 px-sm py-sm text-base"
            style={{ minHeight: tapTarget.web }}
          />
          <View className="mt-md">
            {matches.map((faculty) => (
              <Pressable
                key={faculty.id}
                onPress={() => onSelect({ id: faculty.id, name: faculty.name, colour: faculty.colour_name })}
                className="mb-xs flex-row items-center gap-sm rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
                style={{ minHeight: tapTarget.pos }}
              >
                {faculty.colour_hex !== null && (
                  <View
                    className="h-4 w-4 rounded-full border border-neutral-300"
                    style={{ backgroundColor: faculty.colour_hex }}
                  />
                )}
                <View className="flex-1">
                  <Text className="text-sm font-medium text-neutral-900">{faculty.name}</Text>
                  <Text className={faculty.colour_name === null ? "text-xs text-neutral-400" : "text-xs text-neutral-500"}>
                    {faculty.colour_name ?? "colour not recorded"}
                  </Text>
                </View>
              </Pressable>
            ))}
            {matches.length === 0 && (
              <Text className="text-sm text-neutral-500">No faculty matches &quot;{query.trim()}&quot;.</Text>
            )}
          </View>
        </>
      )}
    </FormScreen>
  );
}
