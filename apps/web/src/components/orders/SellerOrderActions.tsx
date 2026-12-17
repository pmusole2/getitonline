"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Order = Pick<Doc<"orders">, "_id" | "status" | "orderNumber">;

// Keep the operation alive when the order moves out of the active list tab.
// The parent is keyed by account. Changing order routes also invalidates old callbacks.
export function useSellerFulfilment(scope: string) {
  const process = useMutation(api.orders.updateOrderStatus);
  const ship = useMutation(api.orders.markAsShipped);
  const track = useMutation(api.delivery.addOrderTrackingEvent);
  const session = useMemo(
    () => ({ scope, active: false, locked: false }),
    [scope],
  );
  const [pending, setPending] = useState<typeof session | null>(null);
  useLayoutEffect(() => {
    session.active = true;
    return () => {
      session.active = false;
    };
  }, [session]);

  async function update(
    order: Order,
    carrier?: string,
    trackingNumber?: string,
  ) {
    if (!session.active || session.locked) return;
    session.locked = true;
    setPending(session);
    const orderId = order._id;
    let saved = false;
    try {
      if (order.status === "paid") {
        await process({ orderId, status: "processing" });
        saved = true;
        if (!session.active) return;
        await track({
          orderId,
          status: "processing",
          message: `Order ${order.orderNumber} is being prepared by the seller.`,
        });
      } else if (order.status === "processing") {
        await ship({ orderId, shippingCarrier: carrier, trackingNumber });
        saved = true;
        if (!session.active) return;
        await track({
          orderId,
          status: "in_transit",
          carrier,
          trackingNumber,
          message: carrier
            ? `Order ${order.orderNumber} is in transit with ${carrier}.`
            : `Order ${order.orderNumber} has been shipped.`,
        });
      } else return;
      if (session.active)
        toast.success(
          order.status === "paid"
            ? "Order marked as processing"
            : "Order shipped",
        );
    } catch {
      if (session.active)
        toast.error(
          saved
            ? "Order updated, but the tracking notification could not be confirmed."
            : "Could not confirm the update. Check the order status before retrying.",
        );
    } finally {
      session.locked = false;
      if (session.active) setPending(null);
    }
  }
  return { busy: pending === session, update };
}

export function SellerOrderActions({
  order,
  fulfilment,
}: {
  order: Order;
  fulfilment: ReturnType<typeof useSellerFulfilment>;
}) {
  const [open, setOpen] = useState(false);
  const [carrier, setCarrier] = useState("");
  const [number, setNumber] = useState("");
  const { busy, update } = fulfilment;
  if (order.status === "paid")
    return (
      <Button size="sm" disabled={busy} onClick={() => void update(order)}>
        Start Processing
      </Button>
    );
  if (order.status !== "processing") return null;
  return (
    <>
      <Button size="sm" disabled={busy} onClick={() => setOpen(true)}>
        Mark Shipped
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Shipping Details</DialogTitle>
            <DialogDescription>
              Add optional tracking details for order #{order.orderNumber}.
            </DialogDescription>
          </DialogHeader>
          <Label htmlFor="carrier">Courier</Label>
          <Input
            id="carrier"
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
          />
          <Label htmlFor="tracking">Tracking number</Label>
          <Input
            id="tracking"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              onClick={() =>
                void update(
                  order,
                  carrier.trim() || undefined,
                  number.trim() || undefined,
                )
              }
            >
              Mark as Shipped
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
