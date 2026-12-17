"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { formatZMW } from "@gettitonline/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DISPUTE_CATEGORY_DISPLAY_NAMES, ROUTES } from "@/lib/constants";
import { api, type Case, useSubmission } from "./shared";

export function CreateDispute({ orderId, buyerId }: { orderId: Case["orderId"]; buyerId: Case["buyerId"] }) {
  const router = useRouter();
  const create = useMutation(api.disputes.createDispute);
  const { busy, run, notice } = useSubmission();
  const [category, setCategory] = useState<Case["category"]>("not_received");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const valid = title.trim() && description.trim();

  const order = useQuery(api.orders.getOrder, { orderId });
  const owned = order?._id === orderId && order.buyerId === buyerId;
  const existing = useQuery(api.disputes.getDisputeByOrder, owned ? { orderId } : "skip");
  const eligible = owned && ["shipped", "delivered"].includes(order.status);
  const escrow = useQuery(api.escrow.getEscrowByOrder, eligible && existing === null ? { orderId } : "skip");
  if (order === undefined || (owned && existing === undefined)) return <p>Checking order…</p>;
  if (!owned) return <p>Order unavailable. Only the buyer can open a dispute.</p>;
  if (existing)
    return (
      <p>
        This order already has a dispute.{" "}
        <Link className="underline" href={ROUTES.DISPUTE(existing._id)}>
          View dispute
        </Link>
      </p>
    );
  if (!eligible) return <p>Only shipped or delivered orders are eligible for a dispute.</p>;
  if (escrow === undefined) return <p>Checking escrow…</p>;
  if (escrow?.orderId !== orderId || escrow.status !== "held")
    return <p>This order is ineligible because the payment is not held in escrow.</p>;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Open dispute</h1>
      <p>
        Order #{order.orderNumber} · {order.items.length} item(s) · {formatZMW(order.totalAmount)}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid)
            void run(async (current) => {
              const id = await create({
                orderId,
                evidence: [],
                category,
                title: title.trim(),
                description: description.trim(),
              });
              if (current()) router.replace(ROUTES.DISPUTE(id));
            }, "Could not open the dispute. Check your order and try again.");
        }}
      >
        <fieldset disabled={busy} className="space-y-5 rounded-xl border bg-card p-5">
          <label className="block">
            Category
            <select
              className="mt-2 block w-full rounded-md border bg-background p-2"
              value={category}
              onChange={(e) => setCategory(e.target.value as Case["category"])}
            >
              {Object.entries(DISPUTE_CATEGORY_DISPLAY_NAMES).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Title
            <Input required maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="block">
            Description
            <Textarea
              required
              rows={6}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            Your payment stays in escrow while you discuss the issue with the seller.
          </p>
          {notice && <p role="alert">{notice}</p>}
          <Button disabled={!valid || busy}>Submit dispute</Button>
        </fieldset>
      </form>
    </div>
  );
}
