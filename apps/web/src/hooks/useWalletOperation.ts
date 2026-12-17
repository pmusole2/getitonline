"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useConvex, useQueries } from "convex/react";
import { ConvexError } from "convex/values";
import { api } from "../../../../convex/_generated/api";
import { browserCheckoutStorage, walletBalanceCents, type CheckoutStatus } from "../lib/walletCheckoutState";
import { checkoutPayerPhoneValid, type MobileMoneyProvider } from "@gettitonline/shared";

import { useWalletDestinations, type Destination } from "./useWalletDestinations";

type Kind = "top_up_collection" | "withdrawal_transfer";
type RecordData = { version: 1; kind: Kind; requestId: string };
type Status = CheckoutStatus | Error | undefined;

// Convert digit strings directly to integer cents, then check the server's numeric-major round trip.
export function topUpCents(text: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;
  const cents = Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
  return cents > 0 && Number.isSafeInteger(cents) && walletBalanceCents(cents / 100) === cents ? cents : null;
}

function read(key: string) {
  const raw = window.localStorage.getItem(key);
  if (raw === null) return null;
  const data: RecordData = JSON.parse(raw);
  if (
    data?.version !== 1 ||
    Object.keys(data).length !== 3 ||
    !["top_up_collection", "withdrawal_transfer"].includes(data.kind) ||
    typeof data.requestId !== "string" ||
    !/^wallet_[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(data.requestId)
  )
    throw new Error("Invalid recovery");
  return { ...data, raw };
}

function outcome(record: RecordData | null, status: Status) {
  if (!record || !status || status instanceof Error) return "unknown";
  if (
    status.result === "review" ||
    status.requestId !== record.requestId ||
    status.kind !== record.kind ||
    status.reviewNeeded ||
    status.application === "review"
  )
    return "review";
  if (status.application === "applied" && status.accountingApplied) {
    if (status.status === "succeeded" && status.providerStatus === "successful") return "completed";
    if (["failed", "cancelled"].includes(status.status) && status.providerStatus === "failed") return "failed";
    return "review";
  }
  return status.providerStatus !== "pending" && status.status === "unknown" ? "unknown" : "pending";
}

// Only for a fresh top-up action. No post-claim throw site uses these codes.
function denied(error: unknown) {
  if (!(error instanceof ConvexError)) return;
  switch (error.data?.code) {
    case "wallet_duplicate":
      return "Your wallet needs review. Contact support.";
    case "wallet_frozen":
      return "Your wallet is frozen.";
    case "wallet_inactive":
      return "Your wallet is inactive.";
    case "invalid_destination":
      return "Check the number and network.";
    case "invalid_amount":
      return "Check the amount.";
    case "payments_disabled":
    case "not_started":
      return "Payments are temporarily unavailable.";
  }
}

// Withdrawal-specific pre-claim denials. Transport and accounting failures stay held.
function withdrawalDenied(error: unknown) {
  if (!(error instanceof ConvexError)) return;
  switch (error.data?.code) {
    case "wallet_duplicate":
    case "wallet_malformed":
      return "Your wallet needs review. Contact support.";
    case "wallet_missing":
      return "Create a wallet before withdrawing.";
    case "wallet_frozen":
      return "Your wallet is frozen.";
    case "wallet_inactive":
      return "Your wallet is inactive.";
    case "insufficient_funds":
      return "Your available balance is too low.";
    case "account_not_found":
    case "account_unverified":
    case "invalid_destination":
      return "Check your saved destination and review it again.";
    case "invalid_request":
    case "invalid_amount":
      return "Check your withdrawal details and amount.";
    case "payments_disabled":
    case "not_started":
      return "Payments are temporarily unavailable.";
  }
}

// Mounted beneath the account key. Storage mutations are synchronous inside the account lock.
export function useWalletOperation(
  owner: string,
  enabled: boolean,
  balance: number | null,
  current: () => boolean,
) {
  const destinations = useWalletDestinations(current);
  const key = "@gettit/web-wallet-operation/v1/" + encodeURIComponent(owner);
  const client = useConvex();
  const [record, setRecord] = useState<ReturnType<typeof read>>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = record?.requestId;
  const requests = useMemo(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (requestId)
      queries.status = {
        query: api.paymentReconciliation.getStatus,
        args: { requestId },
      };
    return queries;
  }, [requestId]);
  const live: Status = useQueries(requests).status;
  const [checked, setChecked] = useState<{
    raw: string;
    live: Status;
    value: CheckoutStatus;
  }>();
  const status = checked && checked.raw === record?.raw && checked.live === live ? checked.value : live;
  const state = outcome(record ?? null, status);
  const feeCents =
    record?.kind === "withdrawal_transfer" &&
    !(status instanceof Error) &&
    status?.result === "found" &&
    status.kind === record.kind &&
    status.requestId === record.requestId &&
    status.feeCents !== null &&
    Number.isSafeInteger(status.feeCents) &&
    status.feeCents >= 0
      ? status.feeCents
      : null;
  const session = useMemo(() => ({ key, client, active: false, running: false }), [key, client]);
  const latest = useRef({ enabled, state, live, balance });
  useLayoutEffect(() => {
    latest.current = { enabled, state, live, balance };
  });
  useLayoutEffect(() => {
    session.active = true;
    const sync = () => {
      try {
        setRecord(read(key));
      } catch {
        setRecord(undefined);
        setError("Cannot read wallet recovery. Check browser storage or contact support.");
      }
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      session.active = false;
      window.removeEventListener("storage", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [key, session]);

  async function run(work: () => Promise<void>) {
    if (!session.active || !current() || session.running) return;
    session.running = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch {
      if (session.active && current())
        setError("Could not verify the request. Check browser storage or contact support before trying again.");
    } finally {
      session.running = false;
      if (session.active && current()) setBusy(false);
    }
  }

  function topUp(amount: string, phone: string, operator: MobileMoneyProvider) {
    const amountCents = topUpCents(amount);
    if (record !== null || !enabled || !amountCents || !checkoutPayerPhoneValid(phone)) return;
    return send(amountCents, { phone, operator });
  }

  function withdraw(amountCents: number, account: Destination) {
    if (
      record !== null ||
      !enabled ||
      balance === null ||
      amountCents > balance ||
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0 ||
      walletBalanceCents(amountCents / 100) !== amountCents
    )
      return;
    return send(amountCents, { account });
  }

  function send(
    amountCents: number,
    target: { account: Destination } | { phone: string; operator: MobileMoneyProvider },
  ) {
    const ready = () => session.active && current() && latest.current.enabled;
    return run(async () => {
      await navigator.locks.request(key, async () => {
        if (!ready()) return;
        const existing = read(key);
        if (existing) return setRecord(existing);
        if ("account" in target) {
          const matches = await destinations.verify(target.account);
          if (!ready()) return;
          if (!matches) return setError("Destination changed or unavailable. Review it again before withdrawing.");
          if (latest.current.balance === null || amountCents > latest.current.balance)
            return setError("Check your available balance and review the withdrawal again.");
        }
        const requestId = "wallet_" + crypto.randomUUID();
        const raw = JSON.stringify({
          version: 1,
          kind: "account" in target ? "withdrawal_transfer" : "top_up_collection",
          requestId,
        });
        browserCheckoutStorage.setItem(key, raw);
        const saved = read(key);
        if (saved?.raw !== raw) throw new Error("Recovery changed");
        setRecord(saved);
        let reason: string | undefined;
        try {
          if ("account" in target) {
            const result = await client.action(api.providerOperations.initiateWithdrawal, {
              requestId,
              amountCents,
              paymentAccountId: target.account.accountId,
              expectedDestinationKey: target.account.destinationKey,
            });
            if (result.ok === false && result.code === "destination_mismatch")
              reason = "Destination changed. Reload your destinations and review again.";
          } else {
            await client.action(api.providerOperations.initiateTopUpCollection, {
              requestId,
              amountCents,
              ...target,
            });
          }
        } catch (error) {
          reason = "account" in target ? withdrawalDenied(error) : denied(error);
        }
        if (!reason) return;
        // A late refusal can retire only its own bytes, even after navigation.
        browserCheckoutStorage.removeItem(key, raw);
        if (session.active && current()) {
          setRecord(null);
          setError(reason);
          if ("account" in target) await destinations.retry();
        }
      });
    });
  }

  function check() {
    if (!record) return;
    return run(async () => {
      const saved = read(key);
      setRecord(saved);
      if (saved?.raw !== record.raw) return;
      const value = await client.action(api.paymentReconciliation.refresh, {
        requestId: record.requestId,
      });
      if (session.active && current() && latest.current.live === live && read(key)?.raw === record.raw)
        setChecked({ raw: record.raw, live, value });
    });
  }

  function dismiss() {
    if (!record || (state !== "completed" && state !== "failed")) return;
    return run(async () => {
      await navigator.locks.request(key, () => {
        if (!session.active || !current() || latest.current.state !== state) return;
        browserCheckoutStorage.removeItem(key, record.raw);
        setRecord(null);
      });
    });
  }

  return { record, state, feeCents, error, busy, topUp, withdraw, destinations, check, dismiss } as const;
}
