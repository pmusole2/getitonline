"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Photos, RequestedItems } from "@/components/orders/OrderEvidence";
import type { Doc, Id } from "../../../../../convex/_generated/dataModel";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { canManageCatalog } from "@/lib/roles";
import { ROUTES } from "@/lib/constants";
import { ReturnActions } from "./ReturnActions";

type View = { view: "returns" | "reviews" };
type Seller = { sellerId: Id<"users"> };

export function SellerInbox({ view }: View) {
  const access = useAccountAccess();
  const heading = view === "returns" ? "Return requests" : "Reviews received";
  if (access.status !== "ready" || !access.user) {
    return (
      <AccountAccessNotice access={access} heading={heading} signInMessage="Sign in to manage your store." />
    );
  }
  const { user } = access;
  return (
    <div className="container max-w-4xl space-y-5 py-6">
      <Link className="text-sm underline" href={ROUTES.SELL}>
        Seller workspace
      </Link>
      <h1 className="text-2xl font-bold">{heading}</h1>
      <SellerContent key={`${user.clerkId}:${user._id}:${user.role}`} user={user} view={view} />
    </div>
  );
}

function SellerContent({ user, view }: View & { user: AccountUser }) {
  const staff = canManageCatalog(user.role);
  const vendor = useQuery(api.vendors.getMyVendorProfile, staff ? "skip" : {});
  const store = useQuery(api.platform.getStorefront, staff ? {} : "skip");
  if (staff ? !store : vendor === undefined) return <p>Loading store…</p>;
  const sellerId = staff
    ? store?.companySellerUserId
    : vendor?.status === "approved" && vendor.ownerUserId === user._id && user.role !== "moderator"
      ? user._id
      : null;
  if (!sellerId) return <p>{staff ? "Storefront not configured." : "Approved seller access required."}</p>;
  return view === "returns" ? (
    <Returns key={sellerId} sellerId={sellerId} />
  ) : (
    <Reviews sellerId={sellerId} />
  );
}

function ReturnContents({request}: {request: Doc<"returnRequests">}) {
  const order = useQuery(api.orders.getOrder, {orderId:request.orderId});
  return <>
    {order && <p className="text-sm">Order #{order.orderNumber}</p>}
    <RequestedItems request={request} order={order} />
  </>;
}

export function Returns({ sellerId, moderator }: { sellerId?: Seller["sellerId"]; moderator?: boolean }) {
  const requests = useQuery(api.delivery.getReturnRequests, {})?.filter((r) => !sellerId || r.sellerId === sellerId);
  if (!requests) return <p>Loading returns…</p>;
  if (!requests.length) return <p>No return requests yet.</p>;
  return requests.map((request) => (
    <article key={request._id} className="flex flex-wrap justify-between gap-4 rounded-xl border bg-card p-5">
      <div className="min-w-0 flex-1 basis-64 space-y-2 break-words">
        <h2 className="font-semibold capitalize">{request.reason.replaceAll("_", " ")}</h2>
        <p className="text-sm text-muted-foreground">
          {request.status === "refunded" ? "Check order for refund confirmation" : request.status.replaceAll("_", " ")}
          {!moderator && <Link className="ml-2 underline" href={ROUTES.ORDER(request.orderId)}>
            View order
          </Link>}
        </p>
        <ReturnContents request={request} />
        <p>{request.description}</p>
        <Photos urls={request.evidenceUrls} />
      </div>
      <ReturnActions request={request} />
    </article>
  ));
}

function Reviews({ sellerId }: Seller) {
  const reviews = useQuery(api.reviews.getSellerReviews, { sellerId });
  const stats = useQuery(api.reviews.getSellerReviewStats, { sellerId });
  if (!reviews || !stats) return <p>Loading reviews…</p>;
  if (!reviews.length) return <p>No reviews yet.</p>;
  return (
    <>
      <p>
        Average rating · {stats.averageRating.toFixed(1)} / 5 ({stats.totalReviews} total)
        {stats.totalReviews > reviews.length && ` · Latest ${reviews.length} shown`}
      </p>
      {reviews.map((review) => (
        <article key={review._id} className="space-y-2 break-words rounded-xl border bg-card p-5">
          <h2 className="font-semibold">
            {review.rating} / 5 · {review.product?.title ?? "Product review"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {review.reviewer?.firstName ?? "Buyer"} · {new Date(review.createdAt).toLocaleDateString()}
          </p>
          {review.title && <h3 className="font-medium">{review.title}</h3>}
          <p>{review.comment?.trim() || "No comment"}</p>
          <Photos urls={review.photoUrls} />
        </article>
      ))}
    </>
  );
}
