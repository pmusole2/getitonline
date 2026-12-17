"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api, DisputeAccess, nameOf } from "@/components/disputes/shared";
import { Returns } from "@/components/seller/SellerInbox";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { AccountUser } from "@/hooks/useAccountAccess";
import { isReviewerRole } from "@/lib/roles";
import { DISPUTE_STATUS_DISPLAY_NAMES as statuses, ROUTES } from "@/lib/constants";

export default function Disputes() {
  return (
    <DisputeAccess>
      {(user) => (isReviewerRole(user.role) ? <Queue user={user} /> : <p>Staff only.</p>)}
    </DisputeAccess>
  );
}

function Queue({ user }: { user: AccountUser }) {
  const [view, setView] = useState("All active");
  const [status, setStatus] = useState("");
  const moderatorId = user._id;
  const open = useQuery(api.disputes.getOpenDisputes, { moderatorId });
  const mine = useQuery(api.disputes.getModeratorDisputes, { moderatorId });
  const stats = useQuery(
    api.disputes.getDisputeStats,
    user.role === "admin" ? { adminId: moderatorId } : "skip",
  );
  const assigned = new Set(mine?.map((d) => d._id));
  const rows = open?.filter(
    (d) =>
      (!status || d.status === status) &&
      (view === "Assigned to me" ? assigned.has(d._id) : view !== "Unassigned" || !d.moderatorId),
  );
  return (
    <>
      <h1 className="text-2xl font-bold">Dispute queue</h1>
      {open && mine && (
        <p>
          {open.length} active · {mine.length} assigned to me · {open.filter((d) => !d.moderatorId).length}{" "}
          unassigned
          {stats && ` · ${stats.resolved} resolved · ${stats.closed} closed`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {["All active", "Assigned to me", "Unassigned", "Return requests"].map((label) => (
          <Button
            key={label}
            variant={view === label ? "default" : "outline"}
            aria-pressed={view === label}
            onClick={() => setView(label)}
          >
            {label}
          </Button>
        ))}
        {view !== "Return requests" && (
          <select
            aria-label="Case status"
            className="rounded-md border bg-background px-3 py-2"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All active statuses</option>
            {["open", "in_discussion", "moderator_review"].map((s) => (
              <option value={s} key={s}>
                {statuses[s]}
              </option>
            ))}
          </select>
        )}
      </div>
      {view === "Return requests" ? (
        <Returns moderator={user.role === "moderator"} />
      ) : !rows || !mine ? (
        <p>Loading disputes…</p>
      ) : !rows.length ? (
        <p>No matching disputes.</p>
      ) : (
        <div className="divide-y rounded-xl border bg-card">
          {rows.map((d) => (
            <Link
              key={d._id}
              href={ROUTES.ADMIN_DISPUTE(d._id)}
              className="grid items-center gap-3 p-4 hover:bg-muted lg:grid-cols-[1fr_auto_auto]"
            >
              <div>
                <h2 className="font-semibold">{d.title}</h2>
                <p className="text-sm text-muted-foreground">
                  {d.order && `#${d.order.orderNumber} · `}
                  {nameOf(d.buyer)} / {nameOf(d.seller)}
                </p>
              </div>
              <span className="text-sm">
                {new Date(d.createdAt).toLocaleDateString()} ·{" "}
                {assigned.has(d._id) ? "Mine" : d.moderatorId ? "Assigned" : "Unassigned"}
              </span>
              <Badge>{statuses[d.status]}</Badge>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
