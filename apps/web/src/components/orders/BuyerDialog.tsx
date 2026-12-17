import { useLayoutEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { storageUploadMessage, useStorageUpload } from "@/hooks/useStorageUpload";

const reasons = ["wrong_item", "defective", "not_as_described", "damaged_in_transit", "changed_mind", "other"] as const;
type Props = { order: Doc<"orders">; deadline?: number; notifyReturn?: () => void };

export function BuyerDialog({ order, deadline, notifyReturn }: Props) {
  const returning = deadline !== undefined;
  const label = returning ? "Request return" : "Leave review";
  const request = useMutation(api.delivery.requestReturn);
  const review = useMutation(api.reviews.createReview);
  const upload = useStorageUpload();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [quantity, setQuantity] = useState(() => order.items.map((i) => String(i.quantity)));
  const [reason, setReason] = useState<(typeof reasons)[number]>("not_as_described");
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<File[]>([]);
  const active = useRef(false);
  const locked = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function submit() {
    if (!active.current || locked.current) return;
    const requestedItems = order.items.map(({ productId }, i) => ({ productId, quantity: Number(quantity[i]) }));
    if (returning) {
      if (
        !requestedItems.some((i) => i.quantity > 0) ||
        requestedItems.some(
          (item, i) => !Number.isInteger(item.quantity) || item.quantity < 0 || item.quantity > order.items[i].quantity,
        )
      )
        return setError("Choose at least one item and stay within the ordered quantities.");
      if (comment.trim().length < 15) return setError("Describe the reason in at least 15 characters.");
      if (Date.now() > deadline) return setError("The return window has closed.");
    } else if (!Number.isInteger(rating) || rating < 1 || rating > 5)
      return setError("Choose a rating from 1 to 5 stars.");
    if (photos.length > 5 || photos.some((file) => !file.type.startsWith("image/")))
      return setError("Choose up to five images.");
    locked.current = true;
    setBusy(true);
    setError("");
    let saved = false;
    try {
      const urls: string[] = [];
      for (const file of photos) {
        const result = await upload(file);
        if (!active.current) return;
        if (result.status !== "uploaded") return setError(storageUploadMessage(result));
        urls.push(result.url);
      }
      if (returning) {
        if (Date.now() > deadline) return setError("The return window has closed.");
        await request({
          orderId: order._id,
          reason,
          requestedItems: requestedItems.filter((item) => item.quantity > 0),
          description: comment.trim(),
          evidenceUrls: urls,
        });
        notifyReturn?.();
      } else {
        await review({
          orderId: order._id,
          rating,
          title: title.trim() || undefined,
          comment: comment.trim() || undefined,
          photoUrls: urls,
        });
      }
      saved = true;
      if (active.current) {
        setDone(true);
        setOpen(false);
      }
    } catch {
      if (active.current) setError("Submission unconfirmed. Check the order before trying again.");
    } finally {
      locked.current = saved;
      if (active.current) setBusy(false);
    }
  }

  if (done) return <p role="status">{returning ? "Return requested" : "Review submitted"}</p>;
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!busy) {
            setOpen(next);
            setPhotos([]);
          }
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>
            {returning
              ? "Set quantity to zero to leave an item out. A return does not guarantee a refund."
              : "Your rating, comments and photos will be public."}
          </DialogDescription>
          <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
            {returning ? (
              <>
                {order.items.map((item, i) => (
                  <label key={i} className="flex items-center justify-between gap-3">
                    <span className="min-w-0 break-words">
                      {item.title} · {item.quantity} ordered
                    </span>
                    <Input
                      className="w-20"
                      type="number"
                      min={0}
                      max={item.quantity}
                      value={quantity[i]}
                      onChange={(e) => setQuantity(quantity.map((q, j) => (i === j ? e.target.value : q)))}
                    />
                  </label>
                ))}
                <label className="block">
                  Reason
                  <select
                    className="block w-full rounded-md border bg-background p-2 capitalize"
                    value={reason}
                    onChange={(e) => setReason(e.target.value as typeof reason)}
                  >
                    {reasons.map((value) => (
                      <option key={value} value={value}>
                        {value.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label className="block">
                  Rating
                  <select
                    className="block w-full rounded-md border bg-background p-2"
                    value={rating}
                    onChange={(e) => setRating(Number(e.target.value))}
                  >
                    <option value={0}>Choose stars</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n} / 5
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  Title (optional)
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} />
                </label>
              </>
            )}
            <label className="block">
              {returning ? "Description (at least 15 characters)" : "Comment (optional)"}
              <textarea
                rows={3}
                className="block w-full rounded-md border bg-background p-2"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
            <label className="block">
              Photos (up to five) · Anyone with the link can view them
              <Input
                type="file"
                multiple
                accept="image/*"
                onChange={(e) => setPhotos(Array.from(e.target.files ?? []))}
              />
            </label>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <Button disabled={busy} onClick={() => void submit()}>
              {busy ? "Submitting…" : returning ? "Submit return" : "Publish review"}
            </Button>
          </fieldset>
        </DialogContent>
      </Dialog>
    </>
  );
}
