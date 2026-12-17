"use client";

import { useLayoutEffect, useMemo, useState } from "react";
import { ConvexError } from "convex/values";
import { useConvex } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";

const provider = api.providerOperations;
export type Destination = FunctionReturnType<typeof provider.listPaymentAccounts>[number];
type Registration = FunctionArgs<typeof provider.registerPaymentAccount>["destination"];
type Bank = FunctionReturnType<typeof provider.listBanks>["banks"][number];

export function resolved(a: Destination) {
  return (
    !!a.accountId.trim() &&
    !!a.destinationKey.trim() &&
    a.isVerified === true &&
    a.providerResolvedAt !== null &&
    Number.isFinite(a.providerResolvedAt) &&
    a.providerResolvedAt >= 0 &&
    (a.accountName === null || !!a.accountName.trim()) &&
    (a.type === "mobile_money"
      ? !!a.phone.trim() && ["airtel", "mtn", "zamtel"].includes(a.operator)
      : !!a.bankId.trim() && !!a.accountNumber.trim() && (a.bankName === null || !!a.bankName.trim()))
  );
}

// The parent is keyed by the verified owner. Keep snapshots in memory only. Every
// reload replaces the selection objects, even if a disappeared key comes back.
export function useWalletDestinations(current: () => boolean) {
  const client = useConvex();
  const [accounts, setAccounts] = useState<Destination[] | null>();
  const [banks, setBanks] = useState<Bank[]>();
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const session = useMemo(() => {
    let active = false;
    let busy = false;
    let rows: Destination[] | undefined;
    const valid = () => active && current();
    async function reload() {
      rows = undefined;
      setAccounts(undefined);
      try {
        const list = await client.query(provider.listPaymentAccounts, {});
        if (!valid()) return;
        rows = list.map((a) => ({ ...a }));
        setAccounts(rows);
        return rows;
      } catch {
        if (valid()) setAccounts(null);
      }
    }
    async function run(work: () => Promise<unknown>) {
      if (!valid() || busy) return;
      busy = true;
      setLoading(true);
      setNotice("");
      try {
        await work();
      } finally {
        busy = false;
        if (valid()) setLoading(false);
      }
    }
    return {
      mount() {
        active = true;
        void run(reload);
        return () => {
          active = false;
        };
      },
      retry: () => run(reload),
      loadBanks: () =>
        run(async () => {
          try {
            const result = await client.action(provider.listBanks, {});
            if (valid()) setBanks(result.banks);
          } catch {
            if (valid()) setNotice("Bank directory unavailable. Try again.");
          }
        }),
      register: (destination: Registration) =>
        run(async () => {
          if (!rows) return;
          let message = "Destination saved. Review the account details below before withdrawing.";
          try {
            await client.action(provider.registerPaymentAccount, { destination });
          } catch (error) {
            const code = error instanceof ConvexError ? error.data?.code : undefined;
            if (code === "resolution_failed" || code === "invalid_destination") {
              const mobile = destination.type === "mobile_money";
              const details = mobile ? "number and network" : "bank and account number";
              message = code === "resolution_failed"
                ? `Verification failed. The provider may be temporarily unavailable. Check the ${details} or try again later.`
                : `Could not verify this ${mobile ? "mobile" : "bank"} account. Check the ${details}.`;
            } else if (code === "not_started") message = "Destination verification is temporarily unavailable.";
            else message = "Could not confirm registration. Check the saved list before trying again.";
          }
          if (!valid()) return;
          setNotice(message);
          await reload();
        }),
      async verify(approved: Destination) {
        if (busy || !valid() || !rows?.includes(approved) || !resolved(approved)) return false;
        let match = false;
        await run(async () => {
          const list = await reload();
          match = !!list?.some((a) => resolved(a) && JSON.stringify(a) === JSON.stringify(approved));
        });
        return valid() && match;
      },
    };
  }, [client, current]);
  useLayoutEffect(() => session.mount(), [session]);
  return {
    accounts,
    banks,
    notice,
    loading,
    retry: session.retry,
    loadBanks: session.loadBanks,
    verify: session.verify,
    register: (destination: Registration) => {
      if (destination.type === "bank_account" && !banks?.some((b) => b.id === destination.bankId)) return;
      return session.register(destination);
    },
  };
}
