import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/lib/constants";
import { Photos, RequestedItems } from "./OrderEvidence";
import { BuyerDialog } from "./BuyerDialog";

type Props = { order: Doc<"orders">; buyer: boolean };
const escrowLabels = {
  held: "Payment held in escrow",
  disputed: "Payment disputed · awaiting resolution",
  released: "Payment released to the seller",
  refunded: "Payment refunded to the buyer",
  partially_refunded: "Part of the payment was refunded to the buyer",
};

export function OrderPayment({ order, buyer }: Props) {
  const args = { orderId: order._id };
  const escrow = useQuery(api.escrow.getEscrowByOrder, args);
  const dispute = useQuery(api.disputes.getDisputeByOrder, args);
  const needsReview =
    escrow &&
    (escrow.lifecycleProof?.state.kind === "pending" ||
      escrow.orderId !== order._id ||
      escrow.buyerId !== order.buyerId ||
      escrow.sellerId !== order.sellerId);
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Payment protection</h2>
      <p className="text-sm">
        {escrow === undefined
          ? "Checking escrow…"
          : !escrow
            ? "No escrow record."
            : needsReview
              ? "Payment needs review. Settlement is unconfirmed."
              : escrowLabels[escrow.status]}
      </p>
      {dispute && <p className="text-sm">Dispute · {dispute.status.replaceAll("_", " ")}</p>}
      {(dispute || (dispute === null && buyer && ["shipped", "delivered"].includes(order.status))) && (
        <Button asChild variant="outline" className="w-full">
          <Link href={dispute ? ROUTES.DISPUTE(dispute._id) : ROUTES.NEW_DISPUTE(order._id)}>
            {dispute ? "View dispute" : "Open dispute"}
          </Link>
        </Button>
      )}
    </section>
  );
}

function TrackingUpdate({ order }: Pick<Props, "order">) {
  const track = useMutation(api.delivery.addOrderTrackingEvent);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState<"in_transit" | "out_for_delivery" | "delivery_failed">("in_transit");
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (locked.current || !message.trim()) return;
        locked.current = true;
        setBusy(true);
        setError("");
        try {
          await track({
            orderId: order._id,
            status,
            message: message.trim(),
            carrier: order.shippingCarrier,
            trackingNumber: order.trackingNumber,
          });
          setMessage("");
        } catch {
          setError("Update unconfirmed. Check tracking before trying again.");
        } finally {
          locked.current = false;
          setBusy(false);
        }
      }}
    >
      <select
        aria-label="Delivery update"
        className="rounded-md border bg-background p-2"
        disabled={busy}
        value={status}
        onChange={(e) => setStatus(e.target.value as typeof status)}
      >
        <option value="in_transit">In transit</option>
        <option value="out_for_delivery">Out for delivery</option>
        <option value="delivery_failed">Delivery failed</option>
      </select>
      <Input
        disabled={busy}
        className="flex-1 basis-48"
        aria-label="Tracking message"
        placeholder="Message for the buyer"
        value={message}
        onChange={(e) => setMessage(e.target.value)}
      />
      <Button disabled={busy || !message.trim()}>Add tracking event</Button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function OrderActivity({ order, buyer, seller, admin }: Props & { seller: boolean; admin: boolean }) {
  const args = { orderId: order._id };
  const events = useQuery(api.delivery.getOrderTrackingEvents, args);
  const requests = useQuery(api.delivery.getOrderReturnRequests, args);
  const review = useQuery(api.reviews.getReviewByOrder, args);
  const eligible = useQuery(api.reviews.canReviewOrder, buyer && order.status === "completed" ? args : "skip");
  const track = useMutation(api.delivery.addOrderTrackingEvent);
  // A successful request can unmount the dialog before the tracking notification runs.
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  function notifyReturn() {
    if (active.current)
      void track({
        ...args,
        status: "return_requested",
        message: `Return requested for order ${order.orderNumber}.`,
      }).catch(() => undefined);
  }
  const deadline = order.updatedAt + 7 * 86400000;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const remaining = deadline - Date.now();
    if (typeof window !== "undefined" && remaining >= 0) {
      const timer = setTimeout(() => setNow(Date.now()), remaining + 1);
      return () => clearTimeout(timer);
    }
  }, [deadline]);
  const canReturn =
    buyer &&
    ["delivered", "completed"].includes(order.status) &&
    now <= deadline &&
    requests &&
    !requests.some((r) => ["requested", "approved", "in_transit", "received"].includes(r.status));
  const panel = "space-y-4 break-words rounded-xl border bg-card p-5";
  return (
    <>
      <section className={panel}>
        <h2 className="font-semibold">Tracking history</h2>
        {!events ? (
          <p>Loading tracking…</p>
        ) : !events.length ? (
          <p>No tracking events yet.</p>
        ) : (
          <ol className="ml-1 space-y-4 border-l pl-5 text-sm">
            {events.map((event) => (
              <li
                key={event._id}
                className="relative before:absolute before:-left-[25px] before:top-1 before:size-2 before:rounded-full before:bg-primary"
              >
                <p className="font-medium capitalize">
                  {event.status === "refunded"
                    ? "Refund update · check payment protection"
                    : event.status.replaceAll("_", " ")}
                </p>
                <p>{event.message}</p>
                <p className="text-muted-foreground">
                  {[
                    new Date(event.occurredAt).toLocaleString(),
                    event.location?.city,
                    event.carrier,
                    event.trackingNumber,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ol>
        )}
        {(seller || admin) && order.status === "shipped" && <TrackingUpdate order={order} />}
      </section>
      {(requests === undefined || requests.length > 0 || canReturn) && (
        <section className={panel}>
          <h2 className="font-semibold">Returns</h2>
          {!requests && <p>Loading requests…</p>}
          {requests?.map((request) => (
            <article className="space-y-1 text-sm" key={request._id}>
              <h3 className="font-medium capitalize">
                {request.reason.replaceAll("_", " ")} ·{" "}
                {request.status === "refunded"
                  ? "Check payment protection for confirmation"
                  : request.status.replaceAll("_", " ")}
              </h3>
              <RequestedItems order={order} request={request} />
              <p>{request.description}</p>
              <Photos urls={request.evidenceUrls} />
            </article>
          ))}
          {seller && !!requests?.length && (
            <Link className="underline" href={ROUTES.SELLER_RETURNS}>
              Manage returns
            </Link>
          )}
          {canReturn && <BuyerDialog order={order} deadline={deadline} notifyReturn={notifyReturn} />}
        </section>
      )}
      {review ? (
        <section className={panel}>
          <h2 className="font-semibold">Buyer review · {review.rating} / 5</h2>
          {review.title && <h3>{review.title}</h3>}
          <p>{review.comment?.trim() || "No comment"}</p>
          <Photos urls={review.photoUrls} />
        </section>
      ) : (
        review === null && buyer && order.status === "completed" && eligible?.canReview && <BuyerDialog order={order} />
      )}
    </>
  );
}
