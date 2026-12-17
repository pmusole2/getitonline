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
import { api, type Case, nameOf, partyNotice } from "./shared";
import { StaffDecision } from "./StaffDecision";
import { BuyerDecision } from "./BuyerDecision";
import { DisputeChat } from "./DisputeChat";

export function DisputeCase({
  id,
  user,
  staff = false,
}: {
  id: Case["_id"];
  user: AccountUser;
  staff?: boolean;
}) {
  const d = useQuery(api.disputes.getDispute, { disputeId: id });
  const store = useQuery(api.platform.getStorefront, user.role === "catalog_manager" ? {} : "skip");
  if (d === undefined || (user.role === "catalog_manager" && store === undefined))
    return <p>Loading dispute…</p>;
  if (!d || d._id !== id) return <p>Dispute unavailable.</p>;
  const buyer = d.buyerId === user._id;
  const seller = d.sellerId === user._id || store?.companySellerUserId === d.sellerId;
  if (!buyer && !seller && !isReviewerRole(user.role)) return <p>Dispute unavailable.</p>;
  const staffParty = isReviewerRole(user.role) && (buyer || seller);
  const evidence = d.evidence?.filter((item) => /^https:\/\//i.test(item.url));
  const resolution = d.resolution;
  return (
    <>
      <Link href={staff ? ROUTES.ADMIN_DISPUTES : ROUTES.DISPUTES} className="text-sm underline">
        {staff ? "Dispute queue" : "My disputes"}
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
          {!!evidence?.length && (
            <div className="space-y-2">
              <h2 className="font-semibold">Evidence ({evidence.length})</h2>
              {evidence.map(({ url, type }, index) =>
                type === "video" ? (
                  <a key={index} href={url} target="_blank" rel="noreferrer" className="block underline">
                    View video {index + 1}
                  </a>
                ) : (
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
                ),
              )}
            </div>
          )}
          <div className="space-y-2 border-t pt-4 text-sm">
            <p>
              {d.order && user.role === "moderator" ? (
                <>
                  Order #{d.order.orderNumber} · {formatZMW(d.order.totalAmount)}
                </>
              ) : d.order ? (
                <Link href={ROUTES.ORDER(d.orderId)} className="underline">
                  Order #{d.order.orderNumber} · {formatZMW(d.order.totalAmount)}
                </Link>
              ) : (
                "Order unavailable"
              )}
            </p>
            {staff &&
              d.order?.items.map((item, i) => (
                <p key={i}>
                  {item.title} × {item.quantity}
                </p>
              ))}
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
          {staffParty && (
            <div className="space-y-2 border-t pt-4">
              <p>{partyNotice}</p>
              {staff && (
                <Link className="underline" href={ROUTES.DISPUTE(d._id)}>
                  Open my dispute
                </Link>
              )}
            </div>
          )}
          {staff && isReviewerRole(user.role) && !staffParty && <StaffDecision dispute={d} userId={user._id} />}
          {!staff && buyer && <BuyerDecision dispute={d} />}
        </section>
        <DisputeChat dispute={d} userId={user._id} />
      </div>
    </>
  );
}
