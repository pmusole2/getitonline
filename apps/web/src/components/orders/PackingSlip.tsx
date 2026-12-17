"use client";

import type { Doc } from "../../../../../convex/_generated/dataModel";
import { formatZMW } from "@gettitonline/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

export function canPrintSlip(order: Doc<"orders">) {
  return ["paid", "processing", "shipped"].includes(order.status);
}

export function PackingSlip({ order }: { order: Doc<"orders"> }) {
  if (!canPrintSlip(order)) return null;
  const address = order.shippingAddress;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          Packing slip
        </Button>
      </DialogTrigger>
      <DialogContent className="packing-slip max-h-[85vh] overflow-y-auto break-words">
        <DialogTitle>Getitonline Packing Slip</DialogTitle>
        <DialogDescription>Order: {order.orderNumber}</DialogDescription>
        <div>
          <p>Status: {order.status}</p>
          <p>Delivery: {order.deliveryMethodName ?? "Seller delivery"}</p>
          <p>
            Ship to: {address.street}, {address.city}, {address.province}
          </p>
          <p>Phone: {address.phone}</p>
        </div>
        <div>
          <h3 className="font-semibold">Items</h3>
          <ul className="list-disc pl-5">
            {order.items.map((item, index) => (
              <li key={index}>
                {item.title}
                {item.selectedVariantOptions?.length
                  ? ` (${item.selectedVariantOptions.map((o) => `${o.name}: ${o.value}`).join(", ")})`
                  : ""}
                {item.selectedAddOns?.length ? ` + ${item.selectedAddOns.map((a) => a.name).join(", ")}` : ""}
                {` x${item.quantity}`}
              </li>
            ))}
          </ul>
        </div>
        <p>Seller payout: {formatZMW(order.sellerPayout)}</p>
        <Button onClick={() => window.print()}>Print packing slip</Button>
        <style>{`@media print {
          html:has(.packing-slip), body:has(.packing-slip) { background: white !important; overflow: visible !important; }
          body:has(.packing-slip) > :not(.packing-slip), .packing-slip button { display: none !important; }
          body > .packing-slip {
            position: static; translate: none; transform: none; animation: none;
            display: block; max-width: none; max-height: none; overflow: visible;
            border: none; box-shadow: none; background: white;
          }
          .packing-slip, .packing-slip * { color: black !important; }
          .packing-slip > * { margin-bottom: 1rem; }
        }`}</style>
      </DialogContent>
    </Dialog>
  );
}
