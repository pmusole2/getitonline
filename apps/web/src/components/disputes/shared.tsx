"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../../convex/_generated/api";

export { api };
export type Case = NonNullable<FunctionReturnType<typeof api.disputes.getDispute>>;
export const active = (d: Pick<Case, "status">) => !["closed", "resolved"].includes(d.status);
export function nameOf(person: Case["moderator"]) {
  return person ? `${person.firstName} ${person.lastName}` : "Unavailable";
}

export function DisputeAccess({ children }: { children: (user: AccountUser) => ReactNode }) {
  const access = useAccountAccess();
  const user = access.user;
  if (access.status !== "ready" || !user)
    return (
      <AccountAccessNotice access={access} heading="Disputes" signInMessage="Sign in to view disputes." />
    );
  return (
    <div
      className="container mx-auto space-y-5 py-6 [overflow-wrap:anywhere]"
      key={JSON.stringify([user.clerkId, user._id, user.role])}
    >
      {children(user)}
    </div>
  );
}

export const partyNotice = "You are part of this dispute, so another staff member must decide it.";

// Ordinary server errors can be redacted. Only translate recognized reasons.
export function disputeFailure(error: unknown, fallback: string) {
  if (error instanceof ConvexError && error.data === partyNotice) return partyNotice;
  const message = error instanceof Error ? error.message : "";
  if (/Escrow (not found|is no longer holding|cannot be disputed)/.test(message))
    return "Escrow is unavailable for this action. Check the order or contact support.";
  if (/already resolved or closed|cannot be reopened|cannot be resolved at this stage|Can only move to/.test(message))
    return "The case status no longer allows this change. Review the latest details.";
  if (/records need review|already has a recorded resolution|conflicts with the immutable/.test(message))
    return "The existing decision or case records need review. Contact support.";
  if (message.includes("Dispute already exists")) return "This order already has a dispute. Check My disputes.";
  if (message.includes("Order must be delivered or shipped")) return "Wait until the order has shipped to open a dispute.";
  if (/Unauthorized|Forbidden|Only the buyer/.test(message)) return "Your account cannot make this change.";
  return fallback;
}

export const caseChanged = "Confirmation closed because the case changed. Review the latest details.";

// Each keyed form owns one submission. Retired callbacks cannot submit or navigate.
export function useSubmission() {
  const mounted = useRef(false);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function run(action: (current: () => boolean) => Promise<void>, failure: string) {
    if (!mounted.current || locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action(() => mounted.current);
    } catch (error) {
      if (mounted.current) setNotice(disputeFailure(error, failure));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, notice, setNotice, run };
}
