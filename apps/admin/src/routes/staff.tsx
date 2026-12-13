import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { hashPin } from "@sammys/core";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "../lib/auth";
import { getActiveStoreId } from "../lib/activeStore";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";

export const Route = createFileRoute("/staff")({
  component: StaffPage,
});

interface DeviceRow {
  id: string;
  device_code: string;
  label: string;
  auth_user_id: string | null;
  is_active: boolean;
  last_seen_at: string | null;
}

interface StaffRow {
  id: string;
  full_name: string;
  role: "owner" | "manager" | "cashier";
  pin_hash: string | null;
  auth_user_id: string | null;
  is_active: boolean;
}

const cashierSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required"),
  pin: z
    .string()
    .regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits"),
});
type CashierValues = z.infer<typeof cashierSchema>;

const pinSchema = z.object({
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4 to 6 digits"),
});
type PinValues = z.infer<typeof pinSchema>;

const inviteSchema = z.object({
  fullName: z.string().trim().min(1, "Name is required"),
  email: z.string().email("Enter a valid email address"),
  role: z.enum(["owner", "manager"]),
});
type InviteValues = z.infer<typeof inviteSchema>;

/**
 * Every write goes through the edge function — it's what enforces owner-only.
 *
 * Returns the function's response body. Most kinds return nothing worth reading,
 * but provisioning a tablet returns credentials that exist exactly once and
 * cannot be fetched again, so they must not be dropped on the floor here.
 */
async function provision<T = void>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("provision-account", { body });

  if (error) {
    // supabase-js collapses every non-2xx into "Edge Function returned a non-2xx
    // status code" and hangs the real response off error.context. Without this,
    // the function's actual explanation — "Only an owner may manage staff", or
    // whatever auth rejected — is thrown away and the screen says nothing useful.
    const response = (error as { context?: unknown }).context;
    let detail = "";
    if (response instanceof Response) {
      try {
        const raw = await response.clone().text();
        try {
          const parsed = JSON.parse(raw) as { error?: unknown };
          detail = typeof parsed.error === "string" ? parsed.error : raw;
        } catch {
          detail = raw; // not JSON — the raw body still beats a generic string
        }
      } catch {
        // Body unreadable (already consumed, or a network-level failure) —
        // fall through to supabase-js's generic message.
      }
    }
    throw new Error(detail.trim() || error.message);
  }

  const result = data as { error?: string } | null;
  if (result?.error) throw new Error(result.error);
  return data as T;
}

const ROLE_LABEL: Record<StaffRow["role"], string> = {
  owner: "Owner",
  manager: "Manager",
  cashier: "Cashier",
};

/**
 * Staff management — previously the one gap that forced running SQL against
 * production by hand to onboard a cashier or reset a forgotten PIN.
 *
 * Two genuinely different kinds of person live here (ADR-010): owners and
 * managers get a personal login and are *invited* so they set their own
 * password, while cashiers have no account at all and are identified by a PIN
 * verified on the tablet. The screen keeps that distinction visible rather than
 * pretending they're one concept with a role flag.
 *
 * PINs are hashed in the browser and only the hash is sent, so a raw PIN never
 * crosses the wire or lands in a request log.
 */
function StaffPage() {
  const { storeId: homeStoreId, role } = useAuth();
  /**
   * Provision into the branch being viewed, not the one on the login.
   *
   * An owner's JWT names the branch they were created against, which for a
   * two-shop business is simply whichever came first. Without this, every
   * cashier and every tablet added from the portal landed on that branch
   * regardless of the switcher at the top of the screen — so the second shop
   * could never get its first person or its first till.
   *
   * The staff and device lists below are already scoped to the active branch by
   * RLS, so reading one branch while writing to another was the mismatch.
   */
  const activeStoreId = getActiveStoreId();
  const storeId = activeStoreId ?? homeStoreId;

  /**
   * "All branches" is a reporting view, not a place to put a person.
   *
   * With no branch selected, provisioning fell back to the owner's own JWT
   * branch — whichever shop their login happened to be created against. The
   * lists above show every branch at once, so a cashier added from that view
   * appeared to land wherever you were looking and actually landed somewhere
   * else, with nothing on screen to say so.
   */
  const branches = useQuery({
    queryKey: ["stores", "count"],
    queryFn: async () => {
      const { data, error } = await supabase.from("stores").select("id, trading_name").eq("is_active", true);
      if (error) throw error;
      return data;
    },
  });
  const mustPickBranch = activeStoreId === null && (branches.data?.length ?? 1) > 1;
  const branchName = branches.data?.find((b) => b.id === storeId)?.trading_name ?? null;
  const queryClient = useQueryClient();
  const [addingCashier, setAddingCashier] = useState(false);
  const [addingDevice, setAddingDevice] = useState(false);
  const [invitingAdmin, setInvitingAdmin] = useState(false);
  const [resettingPinFor, setResettingPinFor] = useState<StaffRow | null>(null);
  // Confirmations use the app's own Modal, not window.confirm: a native browser
  // dialog is unstyled, ignores the design system entirely, and was the only
  // place in the app that did this.
  const [confirming, setConfirming] = useState<
    { kind: "staff"; person: StaffRow } | { kind: "device"; device: DeviceRow } | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showInactive, setShowInactive] = useState(false);

  const staff = useQuery({
    queryKey: ["staff", showInactive],
    queryFn: async () => {
      let query = supabase
        .from("staff")
        .select("id, full_name, role, pin_hash, auth_user_id, is_active")
        .order("role")
        .order("full_name");
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as StaffRow[];
    },
  });

  /** Total including revoked, so an empty list can say which kind of empty it is. */
  const deviceTotal = useQuery({
    queryKey: ["devices", "total-count"],
    queryFn: async () => {
      const { count, error } = await supabase.from("devices").select("id", { count: "exact", head: true });
      if (error) throw error;
      return count ?? 0;
    },
  });

  const devices = useQuery({
    queryKey: ["devices", showInactive],
    queryFn: async () => {
      let query = supabase
        .from("devices")
        .select("id, device_code, label, auth_user_id, is_active, last_seen_at")
        .order("device_code");
      // A revoked tablet is kept, not deleted — its receipts still have to
      // resolve to the till that issued them. But it is finished as a device,
      // so it does not belong in a list of what the shop is running. The same
      // "Show deactivated" toggle that governs staff reveals it.
      if (!showInactive) query = query.eq("is_active", true);
      const { data, error } = await query;
      if (error) throw error;
      return data as DeviceRow[];
    },
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff"] });

  const addCashier = useMutation({
    mutationFn: async (values: CashierValues) =>
      provision({
        kind: "cashier",
        storeId,
        fullName: values.fullName,
        pinHash: hashPin(values.pin),
      }),
    onSuccess: async () => {
      setAddingCashier(false);
      setNotice("Cashier added — they can unlock the tablet with that PIN once it syncs.");
      await invalidate();
    },
  });

  const inviteAdmin = useMutation({
    mutationFn: async (values: InviteValues) =>
      provision({
        kind: "staff",
        storeId,
        fullName: values.fullName,
        email: values.email,
        role: values.role,
      }),
    onSuccess: async () => {
      setInvitingAdmin(false);
      setNotice("Invite sent — they'll set their own password from the email.");
      await invalidate();
    },
  });

  const setPin = useMutation({
    mutationFn: async ({ staffId, pin }: { staffId: string; pin: string }) =>
      provision({ kind: "set_pin", storeId, staffId, pinHash: hashPin(pin) }),
    onSuccess: async () => {
      setResettingPinFor(null);
      setNotice("PIN updated — it works on the tablet after the next sync.");
      await invalidate();
    },
  });

  /**
   * A tablet's one-time credentials.
   *
   * The password comes back exactly once and is never stored anywhere we can
   * read it again — the tablet exchanges it for a session it keeps in secure
   * storage. So it is shown until dismissed rather than in a toast that
   * disappears while someone is still walking to the till.
   */
  const [deviceCredentials, setDeviceCredentials] = useState<{ email: string; password: string } | null>(null);

  const provisionDevice = useMutation({
    mutationFn: async (values: { deviceCode: string; label: string }) =>
      provision<{ email: string; password: string }>({
        kind: "device",
        storeId,
        deviceCode: values.deviceCode.trim().toUpperCase(),
        label: values.label.trim(),
      }),
    onSuccess: async (result) => {
      setAddingDevice(false);
      setDeviceCredentials({ email: result.email, password: result.password });
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
  });

  const resetDevicePassword = useMutation({
    mutationFn: async (deviceId: string) =>
      provision<{ email: string; password: string }>({ kind: "reset_device_password", storeId, deviceId }),
    onSuccess: (result) => setDeviceCredentials({ email: result.email, password: result.password }),
  });

  const revokeDevice = useMutation({
    mutationFn: async (deviceId: string) => provision({ kind: "revoke_device", storeId, deviceId }),
    onSuccess: async () => {
      setNotice("Device revoked. Its saved login no longer works anywhere, even if the tablet is gone.");
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
    },
  });

  const deactivate = useMutation({
    mutationFn: async (staffId: string) => provision({ kind: "deactivate_staff", storeId, staffId }),
    onSuccess: async () => {
      setNotice("Deactivated. Their past sales stay on record.");
      await invalidate();
    },
  });

  if (role !== "owner") {
    return (
      <div>
        <PageHeader title="Staff" description="Who can use the tablet and the admin portal." />
        <EmptyState
          title="Owner access only"
          description="Managing staff is restricted to the owner account. Ask them to add or update someone."
        />
      </div>
    );
  }

  const error =
    addCashier.error ??
    inviteAdmin.error ??
    setPin.error ??
    deactivate.error ??
    revokeDevice.error ??
    staff.error ??
    devices.error;

  return (
    <div>
      <PageHeader
        title="Staff"
        description="Cashiers unlock the tablet with a PIN. Owners and managers sign in here with their own password."
        actions={
          <>
            <label className="flex items-center gap-xs text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={showInactive}
                onChange={(event) => setShowInactive(event.target.checked)}
                className="accent-primary"
              />
              Show deactivated
            </label>
            <Button onClick={() => setAddingCashier(true)} disabled={mustPickBranch}>
              Add cashier
            </Button>
            <Button variant="outline" onClick={() => setInvitingAdmin(true)}>
              Invite owner or manager
            </Button>
          </>
        }
      />

      {mustPickBranch ? (
        <p className="mb-md rounded-md bg-warning-bg px-sm py-sm text-sm text-warning-fg">
          You are viewing all branches. A cashier or a tablet belongs to one shop, so choose a branch in the
          top bar before adding either — otherwise there is no saying which one they would join.
        </p>
      ) : (
        branchName !== null && (
          <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
            New staff and tablets will be added to <span className="font-medium">{branchName}</span>.
          </p>
        )
      )}

      {notice && (
        <p className="mb-md rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
          {notice}{" "}
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}
      {error && (
        <p className="mb-md rounded-md bg-danger-bg px-sm py-sm text-sm text-danger-fg">
          {errorMessage(error, "Something went wrong")}
        </p>
      )}

      <div className="mt-lg space-y-sm">
        {staff.data?.length === 0 && (
          <EmptyState title="No staff yet" description="Add a cashier or invite a manager to get started." />
        )}

        {staff.data?.map((person) => (
          <Card key={person.id} className="flex flex-wrap items-center justify-between gap-sm p-md">
            <div>
              <p className="font-medium text-foreground">
                {person.full_name}
                {!person.is_active && <span className="ml-sm text-sm text-muted-foreground">(deactivated)</span>}
              </p>
              <p className="text-sm text-muted-foreground">
                {ROLE_LABEL[person.role]} ·{" "}
                {person.auth_user_id
                  ? "signs in with a password"
                  : person.pin_hash
                    ? "unlocks the tablet with a PIN"
                    : "no PIN set — cannot unlock the tablet yet"}
              </p>
            </div>

            {person.is_active && (
              <div className="flex gap-sm">
                <Button variant="outline" onClick={() => setResettingPinFor(person)}>
                  {person.pin_hash ? "Reset PIN" : "Set PIN"}
                </Button>
                <Button variant="outline" onClick={() => setConfirming({ kind: "staff", person })}>
                  Deactivate
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>

      <div className="mt-xl flex flex-wrap items-center justify-between gap-sm">
        <h2 className="text-xl font-semibold text-foreground">Tablets</h2>
        <Button onClick={() => setAddingDevice(true)} disabled={mustPickBranch}>
          Provision a tablet
        </Button>
      </div>
      <p className="mt-xs text-sm text-muted-foreground">
        Revoking deletes a tablet&rsquo;s saved login, so a stolen device loses access even while it&rsquo;s
        switched off and out of reach. Past receipts it issued are unaffected; it has to be set up again to
        be used.
      </p>

      <div className="mt-md space-y-sm">
        {devices.data?.length === 0 &&
          ((deviceTotal.data ?? 0) > 0 && !showInactive ? (
            <EmptyState
              title="No active tablets"
              description={`Every tablet in this branch has been revoked. Their receipts still resolve, but none can be used until one is provisioned again.`}
              action={
                <Button onClick={() => setShowInactive(true)} variant="outline">
                  Show revoked
                </Button>
              }
            />
          ) : (
            <EmptyState title="No devices" description="Provision a tablet to see it here." />
          ))}
        {devices.data?.map((device) => (
          <Card key={device.id} className="flex flex-wrap items-center justify-between gap-sm p-md">
            <div>
              <p className="font-medium text-foreground">
                {device.label}{" "}
                <span className="text-sm text-muted-foreground">({device.device_code})</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {!device.is_active || !device.auth_user_id
                  ? "Revoked — cannot sign in"
                  : device.last_seen_at
                    ? `Active · last seen ${new Date(device.last_seen_at).toLocaleString("en-ZA")}`
                    : "Active"}
              </p>
            </div>
            {device.is_active && device.auth_user_id && (
              <div className="flex flex-wrap gap-sm">
                {/* Two different situations, deliberately not one button.
                    Reset is for a tablet you still trust whose password was
                    lost; revoke is for one you don't, and it deletes the login
                    outright. */}
                <Button
                  variant="outline"
                  onClick={() => resetDevicePassword.mutate(device.id)}
                  disabled={resetDevicePassword.isPending}
                >
                  {resetDevicePassword.isPending ? "Resetting..." : "Reset password"}
                </Button>
                <Button variant="outline" onClick={() => setConfirming({ kind: "device", device })}>
                  Revoke device
                </Button>
              </div>
            )}
          </Card>
        ))}
      </div>

      {addingDevice && (
        <DeviceFormModal
          onSubmit={(values) => provisionDevice.mutate(values)}
          pending={provisionDevice.isPending}
          error={provisionDevice.isError ? errorMessage(provisionDevice.error, "Could not provision the tablet") : null}
          onClose={() => setAddingDevice(false)}
        />
      )}

      {deviceCredentials && (
        <Modal title="Tablet credentials — shown once" onClose={() => setDeviceCredentials(null)}>
          <p className="text-sm text-muted-foreground">
            Type these into the tablet&rsquo;s &ldquo;Set up this device&rdquo; screen. The password is not
            stored anywhere it can be read again — if it is lost, revoke the tablet and provision it afresh.
          </p>
          <div className="mt-md space-y-sm rounded-md border border-border bg-muted p-md font-mono text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Email</p>
              <p className="break-all text-foreground">{deviceCredentials.email}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Password</p>
              <p className="break-all text-foreground">{deviceCredentials.password}</p>
            </div>
          </div>
          <div className="mt-lg flex justify-end">
            <Button onClick={() => setDeviceCredentials(null)}>I have written these down</Button>
          </div>
        </Modal>
      )}

      {confirming && (
        <Modal
          title={confirming.kind === "staff" ? "Deactivate staff member" : "Revoke device"}
          onClose={() => setConfirming(null)}
        >
          <p className="text-sm text-muted-foreground">
            {confirming.kind === "staff"
              ? `${confirming.person.full_name} will no longer appear on the tablet. Their past sales stay on record.`
              : `${confirming.device.label} loses its saved login immediately — it stops working even while switched off and out of reach. Past receipts it issued are unaffected, and it must be set up again to sell.`}
          </p>
          <div className="mt-lg flex justify-end gap-sm">
            <Button variant="outline" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (confirming.kind === "staff") deactivate.mutate(confirming.person.id);
                else revokeDevice.mutate(confirming.device.id);
                setConfirming(null);
              }}
            >
              {confirming.kind === "staff" ? "Deactivate" : "Revoke device"}
            </Button>
          </div>
        </Modal>
      )}

      {addingCashier && (
        <CashierForm
          pending={addCashier.isPending}
          onSubmit={(values) => addCashier.mutate(values)}
          onClose={() => setAddingCashier(false)}
        />
      )}

      {invitingAdmin && (
        <InviteForm
          pending={inviteAdmin.isPending}
          onSubmit={(values) => inviteAdmin.mutate(values)}
          onClose={() => setInvitingAdmin(false)}
        />
      )}

      {resettingPinFor && (
        <PinForm
          person={resettingPinFor}
          pending={setPin.isPending}
          onSubmit={(values) => setPin.mutate({ staffId: resettingPinFor.id, pin: values.pin })}
          onClose={() => setResettingPinFor(null)}
        />
      )}
    </div>
  );
}

function CashierForm({
  pending,
  onSubmit,
  onClose,
}: {
  readonly pending: boolean;
  readonly onSubmit: (values: CashierValues) => void;
  readonly onClose: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CashierValues>({ resolver: zodResolver(cashierSchema) });

  return (
    <Modal title="Add cashier" onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <p className="text-sm text-muted-foreground">
          A cashier has no login and no email — they unlock the tablet with this PIN.
        </p>

        <label className="mt-md block text-sm font-medium text-foreground">Full name</label>
        <Input className="mt-xs" autoFocus {...register("fullName")} />
        {errors.fullName && <p className="mt-xs text-sm text-danger-fg">{errors.fullName.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground">PIN (4–6 digits)</label>
        <Input className="mt-xs" inputMode="numeric" autoComplete="off" {...register("pin")} />
        {errors.pin && <p className="mt-xs text-sm text-danger-fg">{errors.pin.message}</p>}
        <p className="mt-xs text-sm text-muted-foreground">
          Write it down for them now — it&rsquo;s hashed on save and can never be read back, only replaced.
        </p>

        <Button type="submit" disabled={pending} className="mt-lg w-full">
          {pending ? "Adding..." : "Add cashier"}
        </Button>
      </form>
    </Modal>
  );
}

function InviteForm({
  pending,
  onSubmit,
  onClose,
}: {
  readonly pending: boolean;
  readonly onSubmit: (values: InviteValues) => void;
  readonly onClose: () => void;
}) {
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { role: "manager" },
  });

  return (
    <Modal title="Invite owner or manager" onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <p className="text-sm text-muted-foreground">
          They&rsquo;ll get an email and set their own password — you never see or choose it.
        </p>

        <label className="mt-md block text-sm font-medium text-foreground">Full name</label>
        <Input className="mt-xs" autoFocus {...register("fullName")} />
        {errors.fullName && <p className="mt-xs text-sm text-danger-fg">{errors.fullName.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground">Email</label>
        <Input className="mt-xs" type="email" {...register("email")} />
        {errors.email && <p className="mt-xs text-sm text-danger-fg">{errors.email.message}</p>}

        <label className="mt-md block text-sm font-medium text-foreground">Role</label>
        <Controller
          control={control}
          name="role"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger className="mt-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="manager">Manager — void, refund, discount, adjust stock</SelectItem>
                <SelectItem value="owner">Owner — all of that, plus settings and staff</SelectItem>
              </SelectContent>
            </Select>
          )}
        />

        <Button type="submit" disabled={pending} className="mt-lg w-full">
          {pending ? "Sending..." : "Send invite"}
        </Button>
      </form>
    </Modal>
  );
}

function PinForm({
  person,
  pending,
  onSubmit,
  onClose,
}: {
  readonly person: StaffRow;
  readonly pending: boolean;
  readonly onSubmit: (values: PinValues) => void;
  readonly onClose: () => void;
}) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PinValues>({ resolver: zodResolver(pinSchema) });

  return (
    <Modal title={`${person.pin_hash ? "Reset" : "Set"} PIN — ${person.full_name}`} onClose={onClose}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        <p className="text-sm text-muted-foreground">
          The old PIN stops working as soon as the tablet syncs. There is no way to look up what it was.
        </p>

        <label className="mt-md block text-sm font-medium text-foreground">New PIN (4–6 digits)</label>
        <Input className="mt-xs" inputMode="numeric" autoComplete="off" autoFocus {...register("pin")} />
        {errors.pin && <p className="mt-xs text-sm text-danger-fg">{errors.pin.message}</p>}

        <Button type="submit" disabled={pending} className="mt-lg w-full">
          {pending ? "Saving..." : "Save PIN"}
        </Button>
      </form>
    </Modal>
  );
}

function DeviceFormModal({
  onSubmit,
  pending,
  error,
  onClose,
}: {
  readonly onSubmit: (values: { deviceCode: string; label: string }) => void;
  readonly pending: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
}) {
  const [deviceCode, setDeviceCode] = useState("");
  const [label, setLabel] = useState("");

  // The code becomes part of the tablet's login address and prefixes every
  // receipt number it issues, so it has to be short, unique within the branch,
  // and stable. Letters and digits only for the same reason.
  const codeIsValid = /^[A-Za-z0-9]{2,12}$/.test(deviceCode.trim());

  return (
    <Modal title="Provision a tablet" onClose={onClose}>
      <p className="text-sm text-muted-foreground">
        Creates a login for one tablet in the branch you are viewing. The credentials are shown once, on the
        next screen.
      </p>

      <div className="mt-md space-y-md">
        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="device-code">
            Device code
          </label>
          <Input
            id="device-code"
            autoFocus
            className="mt-xs"
            placeholder="TAB2"
            value={deviceCode}
            onChange={(event) => setDeviceCode(event.target.value)}
          />
          <p className="mt-xs text-xs text-muted-foreground">
            Short and permanent — it prefixes every receipt number this tablet issues. Letters and digits, 2
            to 12 characters.
          </p>
          {deviceCode.trim() !== "" && !codeIsValid && (
            <p className="mt-xs text-sm text-danger-fg">Use 2 to 12 letters or digits, no spaces.</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="device-label">
            Label
          </label>
          <Input
            id="device-label"
            className="mt-xs"
            placeholder="Front Counter Tablet"
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <p className="mt-xs text-xs text-muted-foreground">What staff call it, so the right one gets revoked.</p>
        </div>

        {error !== null && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => onSubmit({ deviceCode, label })}
            disabled={!codeIsValid || label.trim() === "" || pending}
          >
            {pending ? "Provisioning..." : "Provision"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
