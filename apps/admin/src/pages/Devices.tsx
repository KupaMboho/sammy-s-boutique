import { useMemo } from "react";
import { Empty, ErrorNote, Loading, PageHeader, Table, td, tdNum } from "../components/ui";
import { useTable } from "../lib/data";
import { showDateTime } from "../lib/format";
import type { Movement, Payment, Sale, Staff } from "../lib/rows";
import { WEB_DEVICE_ID } from "../lib/write";

interface DeviceRow {
  readonly deviceId: string;
  lastSeen: string;
  sales: number;
  staffIds: Set<string>;
}

/** Which phones and tablets have sent anything, and when they last did. */
export function Devices() {
  const sales = useTable<Sale>("sales");
  const payments = useTable<Payment>("payments");
  const movements = useTable<Movement>("stock_movements");
  const staff = useTable<Staff>("staff");

  const devices = useMemo(() => {
    if (!sales.data || !payments.data || !movements.data) return null;
    const byId = new Map<string, DeviceRow>();
    const see = (row: { device_id: string; updated_at: string; staff_id?: string | null }, isSale: boolean) => {
      const d = byId.get(row.device_id) ?? { deviceId: row.device_id, lastSeen: row.updated_at, sales: 0, staffIds: new Set() };
      if (row.updated_at > d.lastSeen) d.lastSeen = row.updated_at;
      if (isSale) d.sales += 1;
      if (row.staff_id) d.staffIds.add(row.staff_id);
      byId.set(row.device_id, d);
    };
    for (const s of sales.data) see(s, true);
    for (const p of payments.data) see(p, false);
    for (const m of movements.data) see(m, false);
    return [...byId.values()].sort((a, b) => (a.lastSeen < b.lastSeen ? 1 : -1));
  }, [sales.data, payments.data, movements.data]);
  const names = new Map((staff.data ?? []).map((s) => [s.id, s.name]));

  const error = sales.error ?? payments.error ?? movements.error;
  return (
    <>
      <PageHeader
        title="Devices"
        subtitle="Last change each phone or tablet sent. A device that has gone quiet may be offline or need signing in."
      />
      {error && <ErrorNote error={error} />}
      {!devices && !error && <Loading what="Loading devices" />}
      {devices &&
        (devices.length === 0 ? (
          <Empty>No device has synced yet.</Empty>
        ) : (
          <Table head={[{ label: "Device" }, { label: "Last change" }, { label: "Sales", numeric: true }, { label: "Used by" }]}>
            {devices.map((d) => (
              <tr key={d.deviceId}>
                <td className={td}>{d.deviceId === WEB_DEVICE_ID ? "This website" : d.deviceId}</td>
                <td className={td}>{showDateTime(d.lastSeen)}</td>
                <td className={tdNum}>{d.sales}</td>
                <td className={td}>
                  {[...d.staffIds].map((id) => names.get(id) ?? "Unknown").join(", ") || "—"}
                </td>
              </tr>
            ))}
          </Table>
        ))}
    </>
  );
}
