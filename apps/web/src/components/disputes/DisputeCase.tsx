"use client";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "convex/react";
import { formatZMW } from "@gettitonline/shared";
import type { AccountUser } from "@/hooks/useAccountAccess";
import { isReviewerRole } from "@/lib/roles";
import { Badge } from "@/components/ui/badge";
import {
  DISPUTE_STATUS_DISPLAY_NAMES as statuses,
  DISPUTE_CATEGORY_DISPLAY_NAMES as categories,
  ROUTES,
} from "@/lib/constants";
import { api, active, type Case, nameOf } from "./shared";
import { BuyerDecision } from "./BuyerDecision";
import { DisputeChat } from "./DisputeChat";

export function DisputeCase({ id, user }: { id: Case["_id"]; user: AccountUser }) {
  const d = useQuery(api.disputes.getDispute, { disputeId: id });
  const store = useQuery(api.platform.getStorefront, user.role === "catalog_manager" ? {} : "skip");
  if (d === undefined || (user.role === "catalog_manager" && store === undefined))
    return <p>Loading dispute…</p>;
  if (!d || d._id !== id) return <p>Dispute unavailable.</p>;
  const buyer = d.buyerId === user._id;
  const seller = d.sellerId === user._id || store?.companySellerUserId === d.sellerId;
  if (!buyer && !seller && !isReviewerRole(user.role)) return <p>Dispute unavailable.</p>;
  const images = d.evidence?.filter((item) => item.type === "image" && /^https:\/\//i.test(item.url));
  const resolution = d.resolution;
  return (
    <>
      <Link href={ROUTES.DISPUTES} className="text-sm underline">
        My disputes
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold">{d.title}</h1>
        <Badge>{statuses[d.status]}</Badge>
      </div>
      <div
        className="grid gap-6 lg:grid-cols-[2fr_3fr]"
        key={JSON.stringify([id, d.orderId, d.escrowId, d.buyerId, d.sellerId])}
      >
        <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
          <h2 className="font-semibold">
            {categories[d.category]} · {new Date(d.createdAt).toLocaleDateString()}
          </h2>
          <p className="whitespace-pre-wrap">{d.description}</p>
          {!!images?.length && (
            <div className="space-y-2">
              <h2 className="font-semibold">Evidence ({images.length})</h2>
              {images.map(({ url }, index) => (
                <Image
                  key={index}
                  unoptimized
                  referrerPolicy="no-referrer"
                  src={url}
                  alt={`Dispute evidence ${index + 1}`}
                  width={640}
                  height={480}
                  className="h-auto w-full rounded-md"
                />
              ))}
            </div>
          )}
          <div className="space-y-2 border-t pt-4 text-sm">
            <p>
              {d.order ? (
                <Link href={ROUTES.ORDER(d.orderId)} className="underline">
                  Order #{d.order.orderNumber} · {formatZMW(d.order.totalAmount)}
                </Link>
              ) : (
                "Order unavailable"
              )}
            </p>
            <p>Buyer · {nameOf(d.buyer)}</p>
            <p>Seller · {nameOf(d.seller)}</p>
            {d.moderator && <p>Moderator · {nameOf(d.moderator)}</p>}
          </div>
          {resolution && (
            <div className="border-t pt-4">
              <h2 className="font-semibold">Resolution · {resolution.type.replaceAll("_", " ")}</h2>
              {resolution.refundAmount !== undefined && (
                <p>Refund amount · {formatZMW(resolution.refundAmount)}</p>
              )}
              <p className="whitespace-pre-wrap">{resolution.notes}</p>
            </div>
          )}
          {buyer && active(d) && !resolution && <BuyerDecision dispute={d} />}
        </section>
        <DisputeChat dispute={d} userId={user._id} />
      </div>
    </>
  );
}
