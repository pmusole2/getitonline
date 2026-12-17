"use client";

import { Fragment, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { ROUTES } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Admin = { adminId: Id<"users"> };
type Stores = FunctionReturnType<typeof api.vendors.listVendorStoresForAdmin>;
type Store = Stores["items"][number];
type Settings = FunctionReturnType<typeof api.platform.getPlatformSettingsForAdmin>;
type Users = FunctionReturnType<typeof api.users.getAllUsers>;
const labels = {
  all: "All",
  pending: "Pending",
  approved: "Approved",
  changes_requested: "Changes Requested",
  suspended: "Suspended",
};
const actions = {
  pending: ["approved", "changes_requested", "suspended"],
  approved: ["changes_requested", "suspended"],
  changes_requested: ["approved", "suspended"],
  suspended: ["approved"],
} as const;
type Decision = Exclude<Store["status"], "pending">;

function matches(search: string, ...fields: (string | undefined)[]) {
  return fields.some((field) => field?.toLowerCase().includes(search.trim().toLowerCase()));
}

export function StoreManagement({ adminId }: Admin) {
  const [saved, setSaved] = useState(false);
  const stores = useQuery(api.vendors.listVendorStoresForAdmin, { adminId });
  const settings = useQuery(api.platform.getPlatformSettingsForAdmin, {});
  const users = useQuery(api.users.getAllUsers, { limit: 100 });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-bold">Stores</h1>
        <Link className="underline" href={ROUTES.STORES}>
          Public directory
        </Link>
      </div>
      {settings && users ? (
        <OfficialStore
          onSaved={setSaved}
          key={JSON.stringify([settings.companySellerUserId, settings.companyDisplayName])}
          adminId={adminId}
          settings={settings}
          users={users}
        />
      ) : (
        <Skeleton className="h-20" />
      )}
      {saved && <p role="status">Storefront updated.</p>}
      {stores ? <VendorTable adminId={adminId} stores={stores} /> : <Skeleton className="h-96" />}
    </div>
  );
}

function OfficialStore({
  adminId,
  settings,
  users,
  onSaved,
}: Admin & { onSaved: (saved: boolean) => void; settings: Settings; users: Users }) {
  const update = useMutation(api.platform.updatePlatformSettings);
  const [name, setName] = useState(settings.companyDisplayName);
  const [seller, setSeller] = useState(settings.companySellerUserId);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const choices = [...users.items];
  if (settings.companySeller && !choices.some((user) => user._id === settings.companySellerUserId))
    choices.push(settings.companySeller);
  const filtered = choices.filter((user) => matches(search, user.firstName + " " + user.lastName, user.email));
  const selected = filtered.find((user) => user._id === seller);
  async function save() {
    if (!selected || saving.current) return;
    saving.current = true;
    setBusy(true);
    onSaved(false);
    setMessage("");
    try {
      await update({ adminId, companyDisplayName: name.trim() || "Gettitonline", companySellerUserId: selected._id });
      onSaved(true);
    } catch {
      setMessage("Unable to save the storefront. Try again.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <details className="rounded-xl border bg-card p-4 [overflow-wrap:anywhere]">
      <summary className="cursor-pointer font-semibold">Official storefront · {settings.companyDisplayName}</summary>
      <p className="my-3 text-sm">
        {settings.companySeller ? (
          <>
            {settings.companySeller.firstName} {settings.companySeller.lastName} ({settings.companySeller.email}){" "}
            <Link className="underline" href={ROUTES.SELLER(settings.companySeller._id)}>
              Preview storefront
            </Link>
          </>
        ) : (
          "No company seller configured yet."
        )}
      </p>
      <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm md:grid-cols-2">
        <label className="block">
          Display name
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          Search by name or email{users.hasMore && " (latest 100 accounts)"}
          <Input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSeller(null);
            }}
          />
        </label>
        <label className="min-w-0 md:col-span-2">
          Company seller account
          <select
            className="block h-10 w-full rounded-md border bg-background px-2"
            value={selected?._id ?? ""}
            onChange={(e) => setSeller(choices.find((user) => user._id === e.target.value)?._id ?? null)}
          >
            <option value="">
              {filtered.length ? "Choose the account that owns official listings" : "No matching accounts"}
            </option>
            {filtered.map((user) => (
              <option key={user._id} value={user._id}>
                {user.firstName} {user.lastName} ({user.email}) · {user.role}
              </option>
            ))}
          </select>
        </label>
        <Button className="justify-self-start" disabled={!selected || busy} onClick={save}>
          {busy ? "Saving…" : "Save storefront"}
        </Button>
        <p role="status">{message}</p>
      </fieldset>
    </details>
  );
}

function VendorTable({ adminId, stores }: Admin & { stores: Stores }) {
  const [filter, setFilter] = useState<keyof typeof labels>(stores.counts.pending ? "pending" : "all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Store["vendorProfileId"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const filtered = stores.items.filter(
    (s) =>
      (filter === "all" || s.status === filter) &&
      matches(
        search,
        s.storeName,
        s.ownerName,
        s.ownerEmail,
        s.contactEmail,
        s.contactPhone,
        s.address.city,
        s.address.province,
      ),
  );
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">Vendor stores</h2>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((status) => (
          <Button
            key={status}
            disabled={busy}
            size="sm"
            variant={filter === status ? "default" : "outline"}
            aria-pressed={filter === status}
            onClick={() => {
              setFilter(status);
              setSelected(null);
            }}
          >
            {labels[status]} ({stores.counts[status]})
          </Button>
        ))}
      </div>
      <Input
        type="search"
        disabled={busy}
        aria-label="Search vendor stores"
        placeholder="Store, owner, contact or city"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setSelected(null);
        }}
      />
      <p role="status" className="text-sm [overflow-wrap:anywhere]">
        {message}
      </p>
      {!filtered.length ? (
        <p>No stores match this filter.</p>
      ) : (
        <Table className="bg-card">
          <TableHeader>
            <TableRow>
              <TableHead>Store</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Owner</TableHead>
              <TableHead className="hidden xl:table-cell">Contact</TableHead>
              <TableHead className="hidden md:table-cell">City</TableHead>
              <TableHead className="hidden xl:table-cell">Latest review note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((store) => {
              const open = store.vendorProfileId === selected;
              return (
                <Fragment key={store.vendorProfileId}>
                  <TableRow
                    className="*:whitespace-normal [overflow-wrap:anywhere]"
                    data-state={open ? "selected" : undefined}
                  >
                    <TableCell>
                      <button
                        className="cursor-pointer text-left font-semibold underline"
                        aria-expanded={open}
                        disabled={busy}
                        onClick={() => {
                          setSelected(open ? null : store.vendorProfileId);
                          setMessage("");
                        }}
                      >
                        {store.storeName}
                      </button>
                    </TableCell>
                    <TableCell>{labels[store.status]}</TableCell>
                    <TableCell className="hidden md:table-cell">{store.ownerName}</TableCell>
                    <TableCell className="hidden xl:table-cell">{store.contactEmail}</TableCell>
                    <TableCell className="hidden md:table-cell">{store.address.city}</TableCell>
                    <TableCell className="hidden xl:table-cell">
                      <span className="line-clamp-2">{store.reviewNotes || "—"}</span>
                    </TableCell>
                  </TableRow>
                  {open && (
                    <TableRow>
                      <TableCell colSpan={6} className="whitespace-normal">
                        <ReviewPanel
                          key={store.vendorProfileId + ":" + store.updatedAt}
                          store={store}
                          adminId={adminId}
                          busy={busy}
                          setBusy={setBusy}
                          onSuccess={(decision) => {
                            setSelected(null);
                            setMessage(store.storeName + " · " + labels[decision]);
                          }}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

function ReviewPanel({
  store,
  adminId,
  busy,
  setBusy,
  onSuccess,
}: Admin & {
  store: Store;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onSuccess: (decision: Decision) => void;
}) {
  const review = useMutation(api.vendors.reviewApplication);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const locked = useRef(false);
  useLayoutEffect(() => {
    locked.current = false;
    return () => {
      locked.current = true;
    };
  }, []);
  async function submit(decision: Decision) {
    if (locked.current || busy) return;
    if (decision === "suspended" && !window.confirm("Suspend " + store.storeName + "?")) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await review({ adminId, vendorProfileId: store.vendorProfileId, decision, reviewNotes: note.trim() || undefined });
      onSuccess(decision);
    } catch {
      locked.current = false;
      setError("Unable to update this store. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-4 p-3 [overflow-wrap:anywhere] md:grid-cols-2">
      <div className="space-y-2">
        <Link className="underline" href={ROUTES.SELLER(store.ownerUserId)}>
          Preview {store.storeName}
        </Link>
        <p>{store.description}</p>
        <p>
          Owner · {store.ownerName} ({store.ownerEmail})
        </p>
        <p>
          Contact · {store.contactEmail} {store.contactPhone}
        </p>
        <p>
          {store.address.street}, {store.address.city}, {store.address.province}, {store.address.country}
        </p>
        <p>Latest review note · {store.reviewNotes || "None"}</p>
      </div>
      <div className="space-y-3">
        <label className="block">
          Review note (optional)
          <Input disabled={busy} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          {actions[store.status].map((decision) => (
            <Button
              key={decision}
              disabled={busy}
              variant={decision === "suspended" ? "destructive" : decision === "approved" ? "default" : "outline"}
              onClick={() => submit(decision)}
            >
              {decision === "approved"
                ? store.status === "pending"
                  ? "Approve"
                  : "Re-approve"
                : decision === "suspended"
                  ? "Suspend"
                  : "Request Changes"}
            </Button>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </div>
  );
}
