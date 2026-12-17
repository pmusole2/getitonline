"use client";

import { formatZMW } from "@gettitonline/shared";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, active, DisputeAccess, nameOf, type Case } from "@/components/disputes/shared";
import { DISPUTE_STATUS_DISPLAY_NAMES as statuses, ROUTES } from "@/lib/constants";

export default function Disputes() {
  return (
    <DisputeAccess>
      {(user) => <List id={user._id} company={user.role === "catalog_manager"} />}
    </DisputeAccess>
  );
}

function List({ id, company }: { id: Case["buyerId"]; company: boolean }) {
  const store = useQuery(api.platform.getStorefront, company ? {} : "skip");
  const sellerId = company ? store?.companySellerUserId : id;
  const [seller, setSeller] = useState(false);
  const buyers = useQuery(api.disputes.getBuyerDisputes, {})?.filter((d) => d.buyerId === id);
  const sales = useQuery(api.disputes.getSellerDisputes, sellerId ? { sellerId } : "skip");
  const sellers =
    company && store !== undefined && !sellerId ? [] : sales?.filter((d) => d.sellerId === sellerId);
  const rows = seller ? sellers : buyers;
  return (
    <>
      <h1 className="text-2xl font-bold">My disputes</h1>
      <div className="flex gap-2">
        {[buyers, sellers].map((items, i) => (
          <Button
            key={i}
            aria-pressed={seller === !!i}
            variant={seller === !!i ? "default" : "outline"}
            onClick={() => setSeller(!!i)}
          >
            {i ? "As seller" : "As buyer"} {items && `(${items.filter(active).length} active)`}
          </Button>
        ))}
      </div>
      {!rows ? (
        <p>Loading disputes…</p>
      ) : !rows.length ? (
        <p>No disputes as {seller ? "seller" : "buyer"}.</p>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {rows.map((d) => (
            <Link
              key={d._id}
              href={ROUTES.DISPUTE(d._id)}
              className="grid items-center gap-2 p-4 hover:bg-muted sm:grid-cols-[1fr_auto_auto] sm:gap-6"
            >
              <div>
                <h2 className="font-semibold">{d.title}</h2>
                <p className="text-sm text-muted-foreground">
                  {d.order && `#${d.order.orderNumber} · ${formatZMW(d.order.totalAmount)} · `}
                  {nameOf("buyer" in d ? d.buyer : d.seller)}
                </p>
              </div>
              <span className="text-sm">{new Date(d.createdAt).toLocaleDateString()}</span>
              <Badge variant={active(d) ? "default" : "secondary"}>{statuses[d.status]}</Badge>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
