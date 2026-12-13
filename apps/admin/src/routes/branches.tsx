import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PageHeader } from "../components/PageHeader";
import { EmptyState } from "../components/EmptyState";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "../lib/auth";
import { setActiveStoreId } from "../lib/activeStore";
import { safeImageDataUri } from "@sammys/core";
import { fileToLogoDataUri } from "../lib/logoUpload";
import { errorMessage } from "../lib/errorMessage";
import { supabase } from "../lib/supabase";
import { BankAccountsModal } from "../components/BankAccountsModal";

export const Route = createFileRoute("/branches")({
  component: BranchesPage,
});

interface StoreRow {
  id: string;
  trading_name: string;
  logo_data_uri: string | null;
  legal_name: string | null;
  address_line1: string | null;
  city: string | null;
  phone_mobile: string | null;
  email: string | null;
  is_active: boolean;
}

/** What a branch still needs before it can trade. */
interface Readiness {
  staff: number;
  staffWithPin: number;
  approvers: number;
  devices: number;
  hirePolicy: number;
  stock: number;
  bankAccounts: number;
}

/**
 * Branches — opening one, and seeing what it still needs.
 *
 * The catalogue, prices, institutions and faculty colours are shared, so a new
 * branch inherits all of them the moment it exists. What it does not inherit is
 * everything tied to a physical shop: people, a till, a hire policy, stock on a
 * shelf.
 *
 * Those gaps used to be invisible. A branch with no hire policy looks perfectly
 * healthy in the portal and refuses the first hire at the counter, which is the
 * worst place to find out. The readiness column says so beforehand.
 */
function BranchesPage() {
  const { role } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<StoreRow | "new" | null>(null);
  const [banking, setBanking] = useState<StoreRow | null>(null);

  const stores = useQuery({
    queryKey: ["stores", "admin"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select("id, trading_name, legal_name, address_line1, city, phone_mobile, email, is_active, logo_data_uri")
        .order("trading_name");
      if (error) throw error;
      return data as StoreRow[];
    },
  });

  /**
   * One pass over the per-branch tables, counted in memory.
   *
   * Deliberately not six count queries per branch: that is 24 round trips for
   * four shops, and these tables are small enough that reading the keys costs
   * less than asking the question repeatedly.
   */
  const readiness = useQuery({
    queryKey: ["branch-readiness"],
    queryFn: async () => {
      const [staff, devices, policies, stock, banks] = await Promise.all([
        supabase.from("staff").select("store_id, role, pin_hash").eq("is_active", true),
        supabase.from("devices").select("store_id").eq("is_active", true),
        supabase.from("hire_policies").select("store_id"),
        supabase.from("stock_levels").select("store_id, qty_on_hand"),
        supabase.from("bank_accounts").select("store_id").eq("is_active", true),
      ]);
      if (staff.error) throw staff.error;
      if (devices.error) throw devices.error;
      if (policies.error) throw policies.error;
      if (stock.error) throw stock.error;
      if (banks.error) throw banks.error;

      const map = new Map<string, Readiness>();
      const of = (id: string): Readiness => {
        const existing = map.get(id);
        if (existing) return existing;
        const fresh: Readiness = {
          staff: 0,
          staffWithPin: 0,
          approvers: 0,
          devices: 0,
          hirePolicy: 0,
          stock: 0,
          bankAccounts: 0,
        };
        map.set(id, fresh);
        return fresh;
      };

      for (const row of staff.data) {
        const r = of(row.store_id);
        r.staff += 1;
        if (row.pin_hash !== null) {
          r.staffWithPin += 1;
          // Only a manager or owner can approve a void, a discount or a shift
          // that does not balance — and only if they can actually unlock the
          // tablet, which needs a PIN.
          if (row.role === "manager" || row.role === "owner") r.approvers += 1;
        }
      }
      for (const row of devices.data) of(row.store_id).devices += 1;
      for (const row of policies.data) of(row.store_id).hirePolicy += 1;
      for (const row of stock.data) if (row.qty_on_hand > 0) of(row.store_id).stock += 1;
      for (const row of banks.data) of(row.store_id).bankAccounts += 1;
      return map;
    },
  });

  const upsert = useMutation({
    mutationFn: async (values: StoreForm & { id?: string; logoDataUri: string | null }) => {
      // The same whitelist the database enforces and the receipt renderer
      // applies, checked here so a bad logo is a sentence the manager can read
      // rather than a raw check-constraint violation. The uploader cannot
      // produce one — it canvas-encodes to PNG — so this is the guard for a
      // value that arrived some other way.
      if (values.logoDataUri !== null && safeImageDataUri(values.logoDataUri) === null) {
        throw new Error("That logo is not a PNG, JPEG, WebP or GIF image. Pick the image file again.");
      }

      const payload = {
        trading_name: values.tradingName.trim(),
        legal_name: values.legalName.trim() === "" ? null : values.legalName.trim(),
        address_line1: values.address.trim() === "" ? null : values.address.trim(),
        city: values.city.trim() === "" ? null : values.city.trim(),
        phone_mobile: values.phone.trim() === "" ? null : values.phone.trim(),
        email: values.email.trim() === "" ? null : values.email.trim(),
        logo_data_uri: values.logoDataUri,
      };
      const { error } = values.id
        ? await supabase.from("stores").update(payload).eq("id", values.id)
        : await supabase.from("stores").insert({
            ...payload,
            // Everything else has a sensible column default. These two do not
            // vary for this business and are wrong to leave to chance.
            timezone: "Africa/Johannesburg",
            currency_code: "ZAR",
          });
      if (error) throw error;
    },
    onSuccess: async () => {
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["stores"] });
      await queryClient.invalidateQueries({ queryKey: ["branch-readiness"] });
    },
  });

  const rows = stores.data ?? [];

  if (role !== "owner") {
    return (
      <div>
        <PageHeader title="Branches" description="The shops this business trades from." />
        <EmptyState
          title="Owner access only"
          description="Opening or editing a branch is restricted to the owner account."
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Branches"
        description="Catalogue, prices and institutions are shared by every branch. People, tablets, a hire policy and stock are not — a new shop starts without them."
        actions={<Button onClick={() => setEditing("new")}>Open a branch</Button>}
      />

      {stores.isPending && <p className="text-sm text-muted-foreground">Loading...</p>}
      {stores.isError && (
        <p className="text-sm text-danger-fg">{errorMessage(stores.error, "Could not load branches")}</p>
      )}

      {stores.isSuccess && rows.length === 0 && (
        <EmptyState
          title="No branches"
          description="A branch is a shop that holds its own stock and its own till."
          action={<Button onClick={() => setEditing("new")}>Open the first one</Button>}
        />
      )}

      <div className="space-y-md">
        {rows.map((store) => (
          <BranchCard
            key={store.id}
            store={store}
            readiness={readiness.data?.get(store.id) ?? null}
            onEdit={() => setEditing(store)}
            onEditBanking={() => setBanking(store)}
          />
        ))}
      </div>

      {banking && (
        <BankAccountsModal
          storeId={banking.id}
          branchName={banking.trading_name}
          onClose={() => setBanking(null)}
        />
      )}

      {editing && (
        <BranchFormModal
          store={editing === "new" ? null : editing}
          submitting={upsert.isPending}
          error={upsert.isError ? errorMessage(upsert.error, "Could not save the branch") : null}
          onClose={() => setEditing(null)}
          onSubmit={(values) => upsert.mutate(editing === "new" ? values : { ...values, id: editing.id })}
        />
      )}
    </div>
  );
}

function BranchCard({
  store,
  readiness,
  onEdit,
  onEditBanking,
}: {
  readonly store: StoreRow;
  readonly readiness: Readiness | null;
  readonly onEdit: () => void;
  readonly onEditBanking: () => void;
}) {
  /**
   * Blockers first, and worded as what the shop cannot do rather than what a
   * table is missing. "No hire policy" means nothing to whoever is opening the
   * shop; "cannot take hires" is the thing they need to know.
   */
  const blockers = useMemo(() => {
    const r = readiness ?? {
      staff: 0,
      staffWithPin: 0,
      approvers: 0,
      devices: 0,
      hirePolicy: 0,
      stock: 0,
      bankAccounts: 0,
    };
    const list: { text: string; fix: string }[] = [];
    if (r.devices === 0) list.push({ text: "No tablet", fix: "Provision one on the Staff page." });
    if (r.staffWithPin === 0)
      list.push({ text: "Nobody can unlock a till", fix: "Add a cashier, or set a PIN on someone who has none." });
    if (r.approvers === 0)
      list.push({
        text: "Nobody can approve a void, a discount or an unbalanced shift",
        fix: "Give a manager or owner at this branch a PIN.",
      });
    if (r.hirePolicy === 0)
      list.push({ text: "Cannot take hires", fix: "Set the hire policy — period, grace, late fee, deposit." });
    if (r.stock === 0)
      list.push({ text: "Nothing in stock", fix: "Count stock in, or transfer it from another branch." });
    // A quotation that cannot say where to pay is one the customer cannot act
    // on, and nobody finds out until it is already in their hands.
    if (r.bankAccounts === 0)
      list.push({
        text: "Quotations and invoices cannot say where to pay",
        fix: "Add the branch's banking details.",
      });
    return list;
  }, [readiness]);

  return (
    <Card className="p-md">
      <div className="flex flex-wrap items-start justify-between gap-md">
        <div className="flex min-w-0 gap-md">
          {/* The logo as it will appear on a receipt, so a wrong or stretched
              one is obvious here rather than on a customer's copy. */}
          {store.logo_data_uri !== null && (
            <img
              src={store.logo_data_uri}
              alt=""
              className="h-10 w-auto max-w-[140px] shrink-0 object-contain"
            />
          )}
          <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-sm">
            <h2 className="text-base font-semibold text-foreground">{store.trading_name}</h2>
            {!store.is_active && <Badge variant="outline">Closed</Badge>}
            {blockers.length === 0 ? (
              <Badge variant="success">Ready to trade</Badge>
            ) : (
              <Badge variant="warning">
                {blockers.length} thing{blockers.length === 1 ? "" : "s"} to set up
              </Badge>
            )}
          </div>
          <p className="mt-xs text-sm text-muted-foreground">
            {[store.address_line1, store.city].filter((part) => part !== null && part !== "").join(", ") ||
              "No address recorded"}
          </p>
          {(store.phone_mobile ?? store.email) !== null && (
            <p className="text-xs text-muted-foreground">
              {[store.phone_mobile, store.email].filter((part) => part !== null && part !== "").join(" · ")}
            </p>
          )}
          </div>
        </div>

        <div className="flex shrink-0 gap-sm">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveStoreId(store.id)}
            title="Switch to this branch and reload"
          >
            Work in this branch
          </Button>
          <Button variant="outline" size="sm" onClick={onEditBanking}>
            Banking
          </Button>
          <Button variant="outline" size="sm" onClick={onEdit}>
            Edit
          </Button>
        </div>
      </div>

      {blockers.length > 0 && (
        <ul className="mt-md space-y-xs border-t border-border pt-sm">
          {blockers.map((blocker) => (
            <li key={blocker.text} className="text-sm">
              <span className="font-medium text-warning-fg">{blocker.text}</span>{" "}
              <span className="text-muted-foreground">{blocker.fix}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

interface StoreForm {
  tradingName: string;
  legalName: string;
  address: string;
  city: string;
  phone: string;
  email: string;
}

function BranchFormModal({
  store,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  readonly store: StoreRow | null;
  readonly submitting: boolean;
  readonly error: string | null;
  readonly onClose: () => void;
  /** The logo travels beside the text fields — `field()` maps every StoreForm key to an input. */
  readonly onSubmit: (values: StoreForm & { logoDataUri: string | null }) => void;
}) {
  const [logo, setLogo] = useState<string | null>(store?.logo_data_uri ?? null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [values, setValues] = useState<StoreForm>({
    tradingName: store?.trading_name ?? "",
    legalName: store?.legal_name ?? "",
    address: store?.address_line1 ?? "",
    city: store?.city ?? "",
    phone: store?.phone_mobile ?? "",
    email: store?.email ?? "",
  });

  const set = (key: keyof StoreForm) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  const field = (key: keyof StoreForm, label: string, placeholder: string, note?: string) => (
    <div>
      <label className="block text-sm font-medium text-foreground" htmlFor={key}>
        {label}
      </label>
      <Input id={key} className="mt-xs" placeholder={placeholder} value={values[key]} onChange={set(key)} />
      {note !== undefined && <p className="mt-xs text-xs text-muted-foreground">{note}</p>}
    </div>
  );

  return (
    <Modal title={store ? "Edit branch" : "Open a branch"} onClose={onClose}>
      <div className="space-y-md">
        {field("tradingName", "Trading name", "THE GOWN FACTORY", "What customers see, and what prints on a receipt.")}
        {field("legalName", "Registered name", "Optional")}
        {field("address", "Street address", "28 Goldman Street, Florida")}
        {field("city", "City", "Roodepoort")}
        {field("phone", "Mobile", "065 500 8302")}
        {field("email", "Email", "florida@ebcgowns.co.za")}

        <div>
          <label className="block text-sm font-medium text-foreground" htmlFor="logo">
            Logo
          </label>
          <p className="mt-xs text-xs text-muted-foreground">
            Heads this branch&rsquo;s receipts, quotations and invoices. Resized on upload and stored on the
            branch, so it prints with the network off. A PNG with a transparent background works best.
          </p>
          {logo !== null && (
            <img src={logo} alt="" className="mt-sm h-12 w-auto max-w-[200px] object-contain" />
          )}
          <div className="mt-sm flex items-center gap-sm">
            <input
              id="logo"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              className="block w-full text-sm text-muted-foreground file:mr-sm file:rounded-md file:border file:border-border file:bg-muted file:px-sm file:py-xs file:text-sm file:text-foreground"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file === undefined) return;
                setLogoError(null);
                void fileToLogoDataUri(file)
                  .then((result) => setLogo(result.dataUri))
                  .catch((error: unknown) =>
                    setLogoError(error instanceof Error ? error.message : "Could not read that image"),
                  );
              }}
            />
            {logo !== null && (
              <Button type="button" variant="ghost" onClick={() => setLogo(null)}>
                Remove
              </Button>
            )}
          </div>
          {logoError !== null && <p className="mt-xs text-sm text-danger-fg">{logoError}</p>}
        </div>

        {store === null && (
          <p className="rounded-md bg-info-bg px-sm py-sm text-sm text-info-fg">
            The new branch inherits the catalogue, prices and institutions immediately. It will still need its
            own staff, tablet, hire policy and stock — the branch list says which are outstanding.
          </p>
        )}

        {error !== null && <p className="text-sm text-danger-fg">{error}</p>}

        <div className="flex justify-end gap-sm">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => onSubmit({ ...values, logoDataUri: logo })}
            disabled={values.tradingName.trim() === "" || submitting}
          >
            {submitting ? "Saving..." : store ? "Save" : "Open branch"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
