"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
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
    } catch {
      if (mounted.current) setNotice(failure);
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return { busy, notice, setNotice, run };
}
