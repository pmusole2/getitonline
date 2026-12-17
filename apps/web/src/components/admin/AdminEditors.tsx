"use client";

import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useSubmission } from "@/components/disputes/shared";

type Deal = Doc<"promotions">;
type Point = Doc<"pickupPoints">;
const value = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function required(data: FormData, key: string) {
  const text = value(data, key);
  if (!text) throw Error("Enter a value for " + key + ".");
  return text;
}

function number(data: FormData, key: string) {
  const n = Number(required(data, key));
  if (!Number.isFinite(n) || n < 0) throw Error("Enter a non-negative number for " + key + ".");
  return n;
}

export function localTime(ms?: number) {
  if (ms === undefined) return "";
  const date = new Date(ms);
  return new Date(ms - date.getTimezoneOffset() * 60000).toISOString().slice(0, -1);
}

function timestamp(text: string, original?: number) {
  const ms = Date.parse(text);
  // A nonexistent local time during a DST jump rolls forward in Date.parse.
  const normalized = (s: string) => s.slice(0, 16) + ":" + Number(s.slice(17) || 0);
  if (!Number.isFinite(ms) || normalized(localTime(ms)) !== normalized(text))
    throw Error("Enter a valid local date and time.");
  return original !== undefined && localTime(original) === localTime(ms) ? original : ms;
}

export function dealFields(data: FormData, row?: Deal) {
  const type = required(data, "type") as Deal["type"];
  const productIds = [...new Set(value(data, "products").split(",").map(s => s.trim()).filter(Boolean))] as Id<"products">[];
  if (!productIds.length && type !== "seller_campaign") throw Error("Enter at least one product ID.");
  const discountType = required(data, "discount") as Deal["discountType"];
  const discountValue = discountType === "compare_at" && !value(data, "amount") ? undefined : number(data, "amount");
  if (discountType === "percent" && (!discountValue || discountValue < 1 || discountValue > 100))
    throw Error("Enter a percentage from 1 to 100.");
  const startsAt = timestamp(required(data, "start"), row?.startsAt);
  const endsAt = value(data, "end") ? timestamp(value(data, "end"), row?.endsAt) : undefined;
  if (endsAt !== undefined && endsAt <= startsAt) throw Error("End must be after start.");
  if ((row?.endsAt !== undefined && endsAt === undefined) ||
      (row?.discountValue !== undefined && discountValue === undefined))
    throw Error("An existing end date or discount value cannot be cleared here.");
  return {
    promotionId: row?._id, sellerId: row?.sellerId, categoryId: row?.categoryId,
    name: required(data, "name"), type, productIds, discountType, discountValue,
    priority: number(data, "priority"), startsAt, endsAt, isActive: data.has("active"),
  };
}

export function pointFields(data: FormData, row?: Point) {
  const zoneId = value(data, "zone") as Id<"deliveryZones">;
  if (row?.zoneId && !zoneId) throw Error("An existing zone cannot be cleared here.");
  return {
    pickupPointId: row?._id, name: required(data, "name"), code: required(data, "code").toUpperCase(),
    zoneId: zoneId || undefined, contactPhone: value(data, "phone"), openingHours: value(data, "hours"),
    address: {
      street: required(data, "street"), city: required(data, "city"), province: required(data, "province"),
      country: row?.address.country ?? "Zambia",
    },
    isActive: data.has("active"),
  };
}

function Editor<T extends Deal | Point>({ title, rows, fields, save, detail }: {
  title: string;
  rows?: T[];
  fields: (row?: T) => ReactNode;
  save: (data: FormData, row?: T) => Promise<unknown>;
  detail: (row: T) => string;
}) {
  const [editing, edit] = useState<T | "new" | null>(null);
  const row = editing && editing !== "new" ? editing : undefined;
  const { busy, run, notice, setNotice } = useSubmission();
  function open(target: T | "new") {
    setNotice("");
    edit(target);
  }
  return <Card>
    <CardHeader><CardTitle>{title}s</CardTitle>
      <Button className="w-fit" onClick={() => open("new")}>Add {title}</Button>
    </CardHeader>
    <CardContent className="divide-y">
      {!editing && <p role="status">{notice}</p>}
      {!rows ? "Loading…" : !rows.length ? "No entries yet." : rows.map(item =>
        <div key={item._id} className="flex flex-wrap items-center gap-3 py-3">
          <div className="min-w-0 flex-1 break-words"><strong>{item.name}</strong>
            <p className="text-sm text-muted-foreground">{detail(item)}</p></div>
          {item.isActive ? "Active" : "Inactive"}
          <Button variant="outline" aria-label={"Edit " + item.name} onClick={() => open(item)}>Edit</Button>
        </div>)}
    </CardContent>
    <Dialog open={!!editing} onOpenChange={v => { if (!v && !busy) { edit(null); setNotice(""); } }}>
      <DialogContent aria-describedby={undefined} showCloseButton={!busy} className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{row ? "Edit" : "Add"} {title}</DialogTitle></DialogHeader>
        <form key={row?._id ?? "new"} onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void run(async current => {
            if (row && rows?.find(r => r._id === row._id)?.updatedAt !== row.updatedAt)
              return setNotice("This entry changed. Close and reopen it.");
            let request;
            try { request = save(data, row); }
            catch (e) { return setNotice(e instanceof Error ? e.message : "Check your entries."); }
            await request;
            if (current()) { edit(null); setNotice(title + " saved."); }
          }, "Save unconfirmed. Check the list and any IDs before retrying.");
        }}>
          <fieldset disabled={busy} className="grid min-w-0 gap-4 text-sm sm:grid-cols-2">
            <label>Name<Input required name="name" defaultValue={row?.name}/></label>
            {fields(row)}
            <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={row?.isActive ?? true}/>Active</label>
            <p role="alert" className="col-span-full">{notice}</p>
            <Button type="submit">{busy ? "Saving…" : "Save"}</Button>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  </Card>;
}

const selectStyle = "block w-full rounded-md border bg-background p-2";
export function Deals({ adminId }: { adminId: Id<"users"> }) {
  const rows = useQuery(api.promotions.listPromotionsForAdmin, { adminId });
  const save = useMutation(api.promotions.upsertPromotion);
  return <Editor<Deal> title="Deal" rows={rows}
    detail={r => r.type.replaceAll("_", " ") + " · " + new Date(r.startsAt).toLocaleString()}
    save={(data, row) => save({ adminId, ...dealFields(data, row) })}
    fields={r => <>
      <label>Type<select className={selectStyle} name="type" defaultValue={r?.type}>
        {["deal_of_day","flash_sale","weekend_sale","sponsored_product","seller_campaign"].map(t =>
          <option key={t} value={t}>{t.replaceAll("_"," ")}</option>)}
      </select></label>
      <label className="col-span-full">Product IDs (comma-separated)<Input name="products" defaultValue={r?.productIds.join(", ")}/></label>
      <p className="col-span-full">Discounts are for display only. Checkout uses the product price.</p>
      <label>Discount<select className={selectStyle} name="discount" defaultValue={r?.discountType}>
        <option value="percent">Percent</option><option value="fixed_amount">Fixed (ZMW)</option><option value="compare_at">Compare at</option>
      </select></label>
      <label>Value (optional for compare at)<Input name="amount" type="number" min="0" step="any" defaultValue={r?.discountValue}/></label>
      <label>Start (local)<Input required name="start" type="datetime-local" step="any" defaultValue={localTime(r?.startsAt)}/></label>
      <label>End (local, optional)<Input name="end" type="datetime-local" step="any" defaultValue={localTime(r?.endsAt)}/></label>
      <label>Priority<Input required type="number" min="0" step="any" name="priority" defaultValue={r?.priority ?? 0}/></label>
    </>}/>;
}

export function PickupPoints({ adminId, zones }: { adminId: Id<"users">; zones: Doc<"deliveryZones">[] }) {
  const rows = useQuery(api.delivery.listPickupPoints, { includeInactive: true });
  const save = useMutation(api.delivery.upsertPickupPoint);
  return <Editor<Point> title="Pickup Point" rows={rows}
    detail={r => [r.code, r.address.street, r.address.city].join(" · ")}
    save={(data, row) => save({ adminId, ...pointFields(data, row) })}
    fields={r => <>
      <label>Code<Input required name="code" defaultValue={r?.code}/></label>
      <label>Zone<select name="zone" className={selectStyle} defaultValue={r?.zoneId ?? ""}>
        <option value="">No zone</option>
        {zones.map(z => <option key={z._id} value={z._id}>{z.name}</option>)}
      </select></label>
      <label>Street<Input required name="street" defaultValue={r?.address.street}/></label>
      <label>City<Input required name="city" defaultValue={r?.address.city}/></label>
      <label>Province<Input required name="province" defaultValue={r?.address.province}/></label>
      <label>Phone (optional)<Input name="phone" defaultValue={r?.contactPhone}/></label>
      <label>Opening hours (optional)<Input name="hours" defaultValue={r?.openingHours}/></label>
    </>}/>;
}
