import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { getDb } from "../lib/db";

interface Faculty {
  id: string;
  name: string;
  colour_name: string | null;
  colour_hex: string | null;
}

interface Spec {
  id: string;
  academic_level: string | null;
  garment_type: string | null;
  qualification_code: string | null;
  spec_text: string;
  colour_codes: string | null;
}

/**
 * What staff currently read off a photocopied sheet, on the screen instead.
 *
 * Read-only and collapsed by default. This is reference, not input: nothing
 * here is parsed, nothing is written, and choosing a faculty does not change a
 * price. It exists because the question "what colour is the Commerce hood?"
 * arrives at the counter constantly and the answer is presently a phone call or
 * a rummage through a folder.
 *
 * Both lists come from the tablet's own database, so it works with the network
 * off — which is when a graduation queue is longest.
 */
export function RegaliaReferencePanel({
  institutionId,
  institutionName,
}: {
  readonly institutionId: string | null;
  readonly institutionName: string;
}) {
  const [open, setOpen] = useState(false);
  const [faculties, setFaculties] = useState<readonly Faculty[]>([]);
  const [specs, setSpecs] = useState<readonly Spec[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (institutionId === null || !open) return;
    let cancelled = false;

    void (async () => {
      try {
        const db = await getDb();
        const [facultyRows, specRows] = await Promise.all([
          db.getAllAsync<Faculty>(
            `select id, name, colour_name, colour_hex from faculties
             where institution_id = $id and is_active = 1 order by name`,
            { $id: institutionId },
          ),
          db.getAllAsync<Spec>(
            `select id, academic_level, garment_type, qualification_code, spec_text, colour_codes
             from institution_regalia_specs where institution_id = $id
             order by academic_level`,
            { $id: institutionId },
          ),
        ]);
        if (cancelled) return;
        setFaculties(facultyRows);
        setSpecs(specRows);
        setLoaded(true);
      } catch {
        if (!cancelled) setLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [institutionId, open]);

  if (institutionId === null) return null;

  return (
    <View className="mt-md rounded-md border border-neutral-200">
      <Pressable
        onPress={() => setOpen(!open)}
        className="flex-row items-center justify-between px-md py-sm active:bg-neutral-50"
        style={{ minHeight: 48 }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text className="text-sm font-medium text-neutral-900">Regalia for {institutionName}</Text>
        <Text className="text-sm text-neutral-500">{open ? "Hide" : "Show"}</Text>
      </Pressable>

      {open && (
        <ScrollView className="px-md pb-md" style={{ maxHeight: 260 }}>
          {!loaded && <Text className="text-sm text-neutral-500">Loading...</Text>}

          {loaded && faculties.length === 0 && specs.length === 0 && (
            <Text className="text-sm text-neutral-500">
              Nothing recorded for {institutionName} yet. The office adds faculty colours and regalia
              specifications in the portal — until then, check the printed sheet.
            </Text>
          )}

          {faculties.length > 0 && (
            <View className="mb-md">
              <Text className="mb-xs text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Faculty colours
              </Text>
              {faculties.map((faculty) => (
                <View key={faculty.id} className="flex-row items-center gap-sm py-xs">
                  {/* The swatch is a hint. The colour name is what the supplier
                      works from, so it is the text that has to be legible. */}
                  {faculty.colour_hex !== null && (
                    <View
                      className="h-4 w-4 rounded-full border border-neutral-300"
                      style={{ backgroundColor: faculty.colour_hex }}
                    />
                  )}
                  <Text className="flex-1 text-sm text-neutral-900">{faculty.name}</Text>
                  <Text className={faculty.colour_name === null ? "text-sm text-neutral-400" : "text-sm text-neutral-700"}>
                    {faculty.colour_name ?? "not recorded"}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {specs.length > 0 && (
            <View>
              <Text className="mb-xs text-xs font-semibold uppercase tracking-wide text-neutral-500">
                Specifications
              </Text>
              {specs.map((spec) => (
                <View key={spec.id} className="py-xs">
                  <Text className="text-xs font-medium text-neutral-700">
                    {[spec.academic_level, spec.garment_type, spec.qualification_code]
                      .filter((part) => part !== null && part !== "")
                      .join(" · ") || "General"}
                  </Text>
                  <Text className="text-sm text-neutral-900">{spec.spec_text}</Text>
                  {spec.colour_codes !== null && (
                    <Text className="text-xs text-neutral-500">{spec.colour_codes}</Text>
                  )}
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}
