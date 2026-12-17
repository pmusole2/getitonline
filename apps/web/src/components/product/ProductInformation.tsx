import { useMemo, useState } from "react";
import { useQueries, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatZMW } from "@gettitonline/shared";
import { Star } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Photos } from "@/components/orders/OrderEvidence";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function DeliveryEstimate({
  city,
  province,
  subtotal,
  weightKg,
}: {
  city?: string;
  province?: string;
  subtotal: number;
  weightKg?: number;
}) {
  const request = useMemo(
    () => ({
      quotes: {
        query: api.delivery.calculateDeliveryQuote,
        args: {
          subtotal,
          ...(city !== undefined && { city }),
          ...(province !== undefined && { province }),
          ...(weightKg !== undefined && { weightKg }),
        },
      },
    }),
    [city, province, subtotal, weightKg],
  );
  const quotes:
    | FunctionReturnType<typeof api.delivery.calculateDeliveryQuote>
    | Error
    | undefined = useQueries(request).quotes;
  return (
    <section className="mt-6 space-y-2 text-sm">
      <h2 className="text-base font-semibold">Delivery Estimate</h2>
      {quotes === undefined ? (
        <p>Loading estimate…</p>
      ) : quotes instanceof Error || !quotes.length ? (
        <p>Delivery quote will be confirmed at checkout.</p>
      ) : (
        quotes.slice(0, 3).map((q) => (
          <p key={q.methodId} className="flex justify-between gap-3">
            <span>{q.name}</span>
            <span className="text-right">
              {q.fee > 0 ? formatZMW(q.fee) : "Free"} • {q.minDays}-{q.maxDays}{" "}
              days
            </span>
          </p>
        ))
      )}
    </section>
  );
}

type ReviewTarget =
  | { productId: Id<"products">; sellerId?: never; admin?: never }
  | { sellerId: Id<"users">; productId?: never; admin?: Id<"users"> };

export function Reviews({ productId, sellerId, admin }: ReviewTarget) {
  const request = useMemo(
    (): Parameters<typeof useQueries>[0] => ({
      reviews:
        sellerId !== undefined
          ? { query: api.reviews.getSellerReviews, args: { sellerId } }
          : {
              query: api.reviews.getProductReviews,
              args: { productId, limit: 6 },
            },
    }),
    [productId, sellerId],
  );
  const reviews:
    | FunctionReturnType<typeof api.reviews.getProductReviews>
    | Error
    | undefined = useQueries(request).reviews;
  const remove = useMutation(api.reviews.deleteReview);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
  async function deleteReview(reviewId: Id<"reviews">) {
    if (
      !admin ||
      deleting ||
      !window.confirm("Remove this review from the storefront?")
    )
      return;
    setFailed(false);
    setDeleting(true);
    try {
      await remove({ reviewId });
    } catch {
      setFailed(true);
    } finally {
      setDeleting(false);
    }
  }
  return (
    <Card className="mt-6 [overflow-wrap:anywhere]">
      <CardHeader>
        <CardTitle>Ratings &amp; Reviews</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {failed && (
          <p role="alert">Could not delete review. Please try again.</p>
        )}
        {reviews === undefined ? (
          <p role="status">Loading reviews…</p>
        ) : reviews instanceof Error ? (
          <p role="alert">Could not load reviews. Please refresh the page.</p>
        ) : !reviews.length ? (
          <p>No reviews yet.</p>
        ) : (
          <>
            <p className="flex items-center gap-2 text-sm">
              <Star
                aria-hidden
                className="size-4 fill-amber-400 text-amber-400"
              />
              {productId && (
                <strong>
                  {(
                    reviews.reduce((sum, r) => sum + r.rating, 0) /
                    reviews.length
                  ).toFixed(1)}
                  /5
                </strong>
              )}
              {reviews.length} recent{" "}
              {reviews.length === 1 ? "review" : "reviews"}
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {reviews.map((r) => (
                <article
                  key={r._id}
                  className="space-y-2 rounded-lg border p-4 text-sm"
                >
                  <header className="flex justify-between gap-2">
                    <strong>
                      {r.reviewer
                        ? sellerId
                          ? r.reviewer.firstName + " " + r.reviewer.lastName
                          : r.reviewer.firstName
                        : "Anonymous"}
                    </strong>
                    <span>{r.rating}/5</span>
                  </header>
                  <p className="text-muted-foreground">
                    {new Date(r.createdAt).toLocaleDateString("en-GB")}
                  </p>
                  {r.title && <h3 className="font-semibold">{r.title}</h3>}
                  {r.comment && (
                    <p className="whitespace-pre-wrap">{r.comment}</p>
                  )}
                  <Photos urls={r.photoUrls?.slice(0, 4)} />
                  {admin && (
                    <Button
                      variant="destructive"
                      size="sm"
                      disabled={deleting}
                      onClick={() => void deleteReview(r._id)}
                    >
                      Delete review
                    </Button>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
