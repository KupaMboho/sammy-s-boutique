import {
  OWNER_STAFF_ID,
  PASSWORD_HINT,
  ROLES,
  ROLE_LABELS,
  type Role,
  passwordProblem,
} from "@sammys/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Modal,
  PageHeader,
  Select,
  Table,
  TextInput,
  td,
} from "../components/ui";
import { useAuth } from "../lib/auth";
import { useSave, useTable } from "../lib/data";
import type { Staff as StaffRow } from "../lib/rows";
import { isLive } from "../lib/rows";
import { staffLogin } from "../lib/staffLogin";
import { insertOf, updateOf } from "../lib/write";

const ORDER: Record<Role, number> = { owner: 0, manager: 1, supervisor: 2 };

export function Staff() {
  const { membership } = useAuth();
  const staff = useTable<StaffRow>("staff");
  const [editing, setEditing] = useState<StaffRow | "new" | null>(null);
  const [loginFor, setLoginFor] = useState<StaffRow | null>(null);
  const toggle = useSave((s: StaffRow, ctx) => [
    updateOf(ctx, "staff", s.id, { is_active: s.is_active === 1 ? 0 : 1 }),
  ]);

  if (membership && !membership.serverHasRoles) {
    return (
      <>
        <PageHeader title="Staff" />
        <Empty>The server needs the staff update before staff can be added.</Empty>
      </>
    );
  }
  const rows = (staff.data ?? [])
    .filter(isLive)
    .sort(
      (a, b) =>
        b.is_active - a.is_active || ORDER[a.role] - ORDER[b.role] || a.name.localeCompare(b.name),
    );

  return (
    <>
      <PageHeader
        title="Staff"
        subtitle="Everyone who uses the phone, the tablet or this website."
        actions={<Button onClick={() => setEditing("new")}>Add staff member</Button>}
      />
      <Card className="mb-6">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Managers see costs, edit products, purchases, expenses and reports.</li>
          <li>
            Supervisors sell, count stock and look after customers. They do not see costs or profit.
          </li>
          <li>Only the owner changes settings, the exchange rate and staff.</li>
          <li>On the phone and tablet each person picks their name and enters their own PIN.</li>
        </ul>
      </Card>
      {staff.error && <ErrorNote error={staff.error} />}
      {toggle.error && <ErrorNote error={toggle.error} />}
      {!staff.data && !staff.error && <Loading what="Loading staff" />}
      {staff.data &&
        (rows.length === 0 ? (
          <Empty>No staff yet. The owner appears once the phone has synced.</Empty>
        ) : (
          <Table
            head={[
              { label: "Name" },
              { label: "Role" },
              { label: "Email" },
              { label: "Website login" },
              { label: "" },
            ]}
          >
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-surface">
                <td className={td}>
                  <span className="text-ink">{s.name}</span>{" "}
                  {s.is_active === 0 && <Badge>Switched off</Badge>}
                </td>
                <td className={td}>{ROLE_LABELS[s.role]}</td>
                <td className={td}>{s.email ?? "—"}</td>
                <td className={td}>
                  {s.user_id ? <Badge tone="success">Has login</Badge> : <Badge>None</Badge>}
                </td>
                <td className={`${td} whitespace-nowrap text-right`}>
                  <Button kind="quiet" onClick={() => setEditing(s)}>
                    Edit
                  </Button>
                  {s.id !== OWNER_STAFF_ID && s.role !== "owner" && (
                    <>
                      <Button
                        kind="quiet"
                        disabled={s.is_active === 0}
                        onClick={() => setLoginFor(s)}
                      >
                        {s.user_id ? "New password" : "Give login"}
                      </Button>
                      <Button
                        kind="quiet"
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate(s)}
                      >
                        {s.is_active === 1 ? "Switch off" : "Switch on"}
                      </Button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ))}
      {editing && (
        <StaffDialog member={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
      {loginFor && <LoginDialog member={loginFor} onClose={() => setLoginFor(null)} />}
    </>
  );
}

function StaffDialog({
  member,
  onClose,
}: {
  readonly member: StaffRow | null;
  readonly onClose: () => void;
}) {
  const isOwner = member?.role === "owner";
  const [name, setName] = useState(member?.name ?? "");
  const [role, setRole] = useState<Role>(member?.role ?? "supervisor");
  const [email, setEmail] = useState(member?.email ?? "");
  const [error, setError] = useState<string | null>(null);
  const save = useSave((values: { name: string; role: Role; email: string | null }, ctx) => [
    member
      ? updateOf(ctx, "staff", member.id, values)
      : insertOf(ctx, "staff", { ...values, user_id: null, is_active: 1 }),
  ]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!name.trim()) return setError("Name: required");
    if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return setError("Email: check it");
    if (member?.user_id && clean !== (member.email ?? "")) {
      return setError("This person already has a login; their email can't change here.");
    }
    setError(null);
    save.mutate({ name: name.trim(), role, email: clean || null }, { onSuccess: onClose });
  }

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={member ? `Edit ${member.name}` : "Add staff member"}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" hint="As it shows on the phone's sign-in screen">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Role">
          <Select value={role} disabled={isOwner} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.filter((r) => isOwner || r !== "owner").map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Email (for a website login)"
          hint="Leave empty if they only use the phone or tablet"
        >
          <TextInput type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        {(error || save.error) && <ErrorNote error={save.error ?? new Error(error ?? "")} />}
        <div className="flex justify-end gap-2">
          <Button kind="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function LoginDialog({
  member,
  onClose,
}: {
  readonly member: StaffRow;
  readonly onClose: () => void;
}) {
  const client = useQueryClient();
  const [password, setPassword] = useState("");
  const action = member.user_id ? "set_password" : "create";
  const problem = password === "" ? null : passwordProblem(password);
  const run = useMutation({
    mutationFn: () => staffLogin(action, member.id, password),
    onSuccess: () => client.invalidateQueries({ queryKey: ["table", "staff"] }),
  });

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={
        action === "create" ? `Website login for ${member.name}` : `New password for ${member.name}`
      }
      description="No email is sent. Tell the person their password yourself; they can change it after signing in."
    >
      {run.isSuccess ? (
        <div className="space-y-4">
          <p role="status" className="rounded-lg bg-success-bg p-3 text-sm text-success-fg">
            Done. {member.name} signs in with {member.email ?? "their email"} and the password you
            chose.
          </p>
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run.mutate();
          }}
          className="space-y-4"
        >
          {!member.email && <ErrorNote error={new Error("Add their email first (Edit).")} />}
          <Field label="Starting password" hint={PASSWORD_HINT}>
            <TextInput
              type="text"
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          {problem && <ErrorNote error={new Error(problem)} />}
          {run.error && <ErrorNote error={run.error} />}
          <div className="flex justify-end gap-2">
            <Button kind="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={run.isPending || password === "" || problem !== null || !member.email}
            >
              {run.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
