import "react-native-get-random-values";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { tapTarget } from "@sammys/ui/tokens";
import { v7 as uuidv7 } from "uuid";
import { getDb } from "../lib/db";
import { writeLocal } from "../lib/sync/writeLocal";
import { FormScreen } from "./ListScreen";

export interface SelectedInstitution {
  readonly id: string;
  readonly name: string;
  readonly paymentTermsDays: number;
}

interface InstitutionRow {
  id: string;
  name: string;
  short_name: string | null;
  type: string | null;
  payment_terms_days: number;
  is_custom: number;
}

/** Plain-English headings, and the order they read best in at a counter. */
const TYPE_ORDER: readonly { key: string; label: string }[] = [
  { key: "traditional_university", label: "Universities" },
  { key: "comprehensive_university", label: "Comprehensive universities" },
  { key: "university_of_technology", label: "Universities of technology" },
  { key: "private_college", label: "Private colleges" },
  { key: "tvet", label: "TVET colleges" },
  { key: "school", label: "Schools" },
  { key: "preschool", label: "Pre-schools" },
  { key: "church", label: "Churches" },
  { key: "other", label: "Other" },
];
const UNTYPED = "Not categorised";

const RECENT_KEY = "recent_institutions";
const RECENT_LIMIT = 5;

async function loadRecentIds(): Promise<readonly string[]> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `select value from device_prefs where key = $k`,
      { $k: RECENT_KEY },
    );
    if (!row) return [];
    const parsed: unknown = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Remembers the last few institutions used, on this device only.
 *
 * Deliberately not synced: which universities this counter serves most is a
 * property of where the tablet stands, and pushing it would make one shop's
 * habits reorder another's list. Stored in `device_prefs`, which is absent from
 * TABLE_SYNC_SCOPE, and written through the local db directly rather than
 * writeLocal — so it can never reach the outbox.
 */
async function rememberRecent(id: string): Promise<void> {
  try {
    const db = await getDb();
    const current = await loadRecentIds();
    const next = [id, ...current.filter((existing) => existing !== id)].slice(0, RECENT_LIMIT);
    await db.runAsync(
      `insert into device_prefs (key, value, updated_at) values ($k, $v, $t)
       on conflict(key) do update set value = excluded.value, updated_at = excluded.updated_at`,
      { $k: RECENT_KEY, $v: JSON.stringify(next), $t: new Date().toISOString() },
    );
  } catch {
    // A picker that cannot remember is a smaller problem than one that throws.
  }
}

/**
 * Which institution the graduate studied at.
 *
 * Drives the price (a group rate beats the walk-in list) and the faculty
 * colours staff can pick from, so it is asked before those and not buried.
 *
 * Grouped by type with recently used pinned on top, because a counter in
 * Roodeport sees the same six universities all week and should not have to
 * search for them. Search still beats the grouping the moment anyone types.
 */
export function InstitutionPickerModal({
  storeId,
  onSelect,
  onClose,
}: {
  readonly storeId: string | null;
  readonly onSelect: (institution: SelectedInstitution) => void;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<readonly InstitutionRow[]>([]);
  const [recentIds, setRecentIds] = useState<readonly string[]>([]);
  const [addingOther, setAddingOther] = useState(false);
  const [otherName, setOtherName] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    try {
      const db = await getDb();
      const all = await db.getAllAsync<InstitutionRow>(
        `select id, name, short_name, type, payment_terms_days, is_custom
         from institutions where is_active = 1 order by name`,
      );
      setRows(all);
    } catch {
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void reload();
    void loadRecentIds().then(setRecentIds);
  }, [reload]);

  const choose = useCallback(
    (row: InstitutionRow) => {
      void rememberRecent(row.id);
      onSelect({ id: row.id, name: row.name, paymentTermsDays: row.payment_terms_days });
    },
    [onSelect],
  );

  const term = query.trim().toLowerCase();

  const matches = useMemo(() => {
    if (term === "") return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(term) || (row.short_name ?? "").toLowerCase().includes(term),
    );
  }, [rows, term]);

  const recent = useMemo(
    () =>
      recentIds
        .map((id) => rows.find((row) => row.id === id))
        .filter((row): row is InstitutionRow => row !== undefined),
    [recentIds, rows],
  );

  const grouped = useMemo(() => {
    const byType = new Map<string, InstitutionRow[]>();
    for (const row of matches) {
      const key = row.type ?? UNTYPED;
      byType.set(key, [...(byType.get(key) ?? []), row]);
    }
    const ordered: { label: string; rows: InstitutionRow[] }[] = [];
    for (const { key, label } of TYPE_ORDER) {
      const group = byType.get(key);
      if (group !== undefined && group.length > 0) ordered.push({ label, rows: group });
    }
    const untyped = byType.get(UNTYPED);
    if (untyped !== undefined && untyped.length > 0) ordered.push({ label: UNTYPED, rows: untyped });
    return ordered;
  }, [matches]);

  /**
   * The "Other" path.
   *
   * Creates a real institutions row flagged `is_custom`, rather than storing a
   * loose string on the line. A string prices nothing and reports as nothing —
   * the graduate would silently get walk-in rates and never appear in any
   * per-institution figure. A flagged record does both, and the portal lists it
   * for review and merging, which is where the inevitable
   * "wits"/"Wits Uni"/"WITS" duplicates get cleaned up.
   */
  const addOther = useCallback(async () => {
    const name = otherName.trim();
    if (name === "" || storeId === null) return;

    const clash = rows.find((row) => row.name.trim().toLowerCase() === name.toLowerCase());
    if (clash !== undefined) {
      // Already listed under that exact name — pick it rather than making a
      // second one, which is the duplicate this whole flow creates.
      choose(clash);
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const id = uuidv7();
      await writeLocal("institutions", "insert", {
        id,
        // Null store_id would mean "shared by every branch", which is a claim
        // only an admin should make. A till entry belongs to the shop that
        // typed it until someone reviews it.
        store_id: storeId,
        name,
        short_name: null,
        type: "other",
        price_group_id: null,
        is_custom: 1,
        notes: "Added at the till — needs review",
        payment_terms_days: 30,
        is_active: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      void rememberRecent(id);
      onSelect({ id, name, paymentTermsDays: 30 });
    } catch {
      setSaveError("Could not save that institution. Try again, or pick one from the list.");
      setSaving(false);
    }
  }, [otherName, storeId, rows, choose, onSelect]);

  const row = (institution: InstitutionRow, showType: boolean) => (
    <Pressable
      key={institution.id}
      onPress={() => choose(institution)}
      className="rounded-md border border-neutral-200 px-md py-sm active:bg-neutral-50"
      style={{ minHeight: tapTarget.pos, justifyContent: "center" }}
    >
      <Text className="text-sm font-medium text-neutral-900">
        {institution.name}
        {institution.short_name !== null && (
          <Text className="text-neutral-500"> ({institution.short_name})</Text>
        )}
      </Text>
      {showType && institution.is_custom === 1 && (
        <Text className="text-xs text-neutral-500">Added at the till — not yet reviewed</Text>
      )}
    </Pressable>
  );

  if (addingOther) {
    return (
      <FormScreen title="Add an institution" onClose={() => setAddingOther(false)}>
        <Text className="text-sm text-neutral-600">
          Type the full name as the graduate gives it. It is saved for review, so the office can tidy it up
          and merge it if it turns out to be one already on the list.
        </Text>
        <TextInput
          value={otherName}
          onChangeText={setOtherName}
          placeholder="e.g. Boston City Campus"
          autoFocus
          className="mt-md rounded-md border border-neutral-300 px-sm py-sm text-base"
          style={{ minHeight: tapTarget.web }}
        />
        <Text className="mt-xs text-xs text-neutral-500">
          This gets the standard walk-in prices. Negotiated rates only apply once the office has set them up.
        </Text>
        {saveError !== null && <Text className="mt-md text-sm text-danger-fg">{saveError}</Text>}
        <View className="mt-lg flex-row justify-end gap-sm">
          <Pressable
            onPress={() => setAddingOther(false)}
            className="rounded-md px-md py-sm"
            style={{ minHeight: 48, justifyContent: "center" }}
          >
            <Text className="text-sm text-neutral-600">Back</Text>
          </Pressable>
          <Pressable
            onPress={() => void addOther()}
            disabled={otherName.trim() === "" || saving}
            className="rounded-md bg-navy-500 px-md py-sm active:bg-navy-600"
            style={{ minHeight: 48, justifyContent: "center", opacity: otherName.trim() === "" || saving ? 0.5 : 1 }}
          >
            <Text className="text-sm font-medium text-white">{saving ? "Saving..." : "Use this name"}</Text>
          </Pressable>
        </View>
      </FormScreen>
    );
  }

  return (
    <FormScreen title="Where did they study?" onClose={onClose}>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search by name or short name"
        autoFocus
        className="rounded-md border border-neutral-300 px-sm py-sm text-base"
        style={{ minHeight: tapTarget.web }}
      />

      <View className="mt-md">
        {term === "" && recent.length > 0 && (
          <View className="mb-md gap-xs">
            <Text className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Recently used</Text>
            {recent.map((institution) => row(institution, false))}
          </View>
        )}

        {grouped.map((group) => (
          <View key={group.label} className="mb-md gap-xs">
            <Text className="text-xs font-semibold uppercase tracking-wide text-neutral-500">{group.label}</Text>
            {group.rows.map((institution) => row(institution, true))}
          </View>
        ))}

        {matches.length === 0 && (
          <Text className="text-sm text-neutral-500">
            {term.length > 0 ? `No match for "${query.trim()}".` : "No institutions synced yet."}
          </Text>
        )}
      </View>

      <Pressable
        onPress={() => {
          setOtherName(query.trim());
          setAddingOther(true);
        }}
        disabled={storeId === null}
        className="mt-md rounded-md border border-dashed border-neutral-300 px-md py-sm active:bg-neutral-50"
        style={{ minHeight: tapTarget.pos, justifyContent: "center", opacity: storeId === null ? 0.5 : 1 }}
      >
        <Text className="text-sm font-medium text-neutral-900">Not on the list — add it</Text>
        <Text className="text-xs text-neutral-500">Saved for the office to review</Text>
      </Pressable>
    </FormScreen>
  );
}
