import { useLayoutEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { formatZMW } from "@gettitonline/shared";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function ReturnActions({ request }: { request: Doc<"returnRequests"> }) {
  const review = useMutation(api.delivery.reviewReturnRequest);
  const [open, setOpen] = useState<symbol | null>(null);
  const pending = useRef(open);
  function changeOpen(value: boolean) {
    pending.current = value ? Symbol() : null;
    setOpen(pending.current);
  }
  if (open && request.status !== "received") setOpen(null);
  useLayoutEffect(() => {
    if (request.status !== "received") pending.current = null;
  }, [request.status]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [finished, setFinished] = useState(false);
  useLayoutEffect(() => {
    lock.current = false;
    return () => {
      lock.current = true;
    };
  }, []);
  const confirm = open !== null && request.status === "received";
  const escrow = useQuery(api.escrow.getEscrowByOrder, confirm ? { orderId: request.orderId } : "skip");
  const amount = escrow?.grossAmount;
  const verified =
    escrow &&
    escrow.sellerId === request.sellerId &&
    escrow.buyerId === request.buyerId &&
    escrow.orderId === request.orderId &&
    Number.isFinite(amount) &&
    amount !== undefined &&
    amount > 0;

  async function submit(status: "approved" | "rejected" | "received" | "refunded") {
    if (lock.current) return;
    if (status === "refunded" && (!verified || !open || pending.current !== open)) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    changeOpen(false);
    let final = false;
    try {
      const result = await review({ returnRequestId: request._id, status });
      if (status === "refunded") {
        final = true;
        const outcome = result && "accountingOutcome" in result ? result.accountingOutcome : null;
        setMessage(
          outcome === "applied" && result?.status === "refunded"
            ? "Buyer refunded."
            : outcome === "review"
              ? "Refund pending review. Payment is unconfirmed."
              : "Refund unconfirmed. Check the order or contact support.",
        );
      }
    } catch (error) {
      setMessage(
        error instanceof ConvexError && typeof error.data === "string"
          ? error.data
          : "Update unconfirmed. Check the order before retrying.",
      );
    } finally {
      lock.current = final;
      setFinished(final);
      setBusy(false);
    }
  }

  return (
    <div className="flex max-w-full flex-wrap items-start gap-2 sm:max-w-xs">
      {request.status === "requested" && (
        <>
          <Button disabled={busy} onClick={() => void submit("approved")}>
            Approve
          </Button>
          <Button disabled={busy} variant="outline" onClick={() => void submit("rejected")}>
            Reject
          </Button>
        </>
      )}
      {["approved", "in_transit"].includes(request.status) && (
        <Button disabled={busy} onClick={() => void submit("received")}>
          Received
        </Button>
      )}
      {request.status === "received" && (
        <>
          <Button disabled={busy || finished} onClick={() => changeOpen(true)}>
            Refund buyer
          </Button>
          <Dialog open={confirm} onOpenChange={changeOpen}>
            <DialogContent>
              <DialogTitle>Refund buyer?</DialogTitle>
              <DialogDescription>
                {escrow === undefined
                  ? "Checking amount…"
                  : verified
                    ? `Refund the full order amount of ${formatZMW(amount)} to the buyer, even for a partial return? This cannot be undone.`
                    : "Cannot verify the refund amount. Contact support."}
              </DialogDescription>
              <Button disabled={!verified || busy} onClick={() => void submit("refunded")}>
                Confirm full refund
              </Button>
              <Button variant="outline" onClick={() => changeOpen(false)}>
                Cancel
              </Button>
            </DialogContent>
          </Dialog>
        </>
      )}
      <p role="status" className="basis-full text-sm">
        {busy ? "Submitting…" : message}
      </p>
    </div>
  );
}
