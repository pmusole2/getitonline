"use client";

import { useCallback, useState } from "react";
import { checkoutPayerPhoneValid, formatZMW } from "@gettitonline/shared";
import { usePaymentAvailability } from "@/hooks/usePaymentAvailability";
import { topUpCents, useWalletOperation } from "@/hooks/useWalletOperation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MobileMoneyFields, usePaymentChoice } from "@/components/orders/PaymentChoice";

import { useClerk } from "@clerk/nextjs";
import { walletBalanceCents } from "@/lib/walletCheckoutState";
import { WalletDestinations } from "./WalletDestinations";

const withdrawals = {
  pending:
    "Withdrawal pending. Reserved money is deducted from your available balance while the transfer is processed.",
  completed: "Withdrawal completed.",
  failed: "Withdrawal failed. The reserved money has been returned to your wallet.",
  review: "Withdrawal under review. Contact support before withdrawing again.",
  unknown: "Withdrawal status is unknown. Do not withdraw again. Check status or contact support.",
};

const messages = {
  pending: "Waiting for approval. Approve the payment on your phone.",
  completed: "Completed. The money has been added to your wallet.",
  failed: "Failed or cancelled. Dismiss this result before trying again.",
  review: "Under review. Contact support before paying again.",
  unknown: "Payment status is unknown. Do not pay again. Check status or contact support.",
};

export function WalletTopUp({
  owner,
  wallet,
}: {
  owner: string;
  wallet: { isFrozen?: boolean; isActive: boolean; balance: number } | null;
}) {
  const available = usePaymentAvailability() === "available";
  const reason = !available
    ? "Payments are temporarily unavailable."
    : !wallet
      ? "Create a wallet before topping up or withdrawing."
      : wallet.isFrozen
        ? "Top-ups and withdrawals are unavailable while your wallet is frozen."
        : !wallet.isActive
          ? "Your wallet is inactive. Contact support."
          : "";
  const clerk = useClerk();
  const sessionId = clerk.session?.id;
  const current = useCallback(
    () => !!sessionId && clerk.session?.id === sessionId && clerk.user?.id === owner.split("/")[0],
    [clerk, sessionId, owner],
  );
  const balance = walletBalanceCents(wallet?.balance);
  const op = useWalletOperation(owner, !reason, balance, current);
  return (
    <section
      aria-label="Wallet payments"
      className="mb-6 space-y-3 rounded-xl border bg-card p-4 text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Top up or withdraw</h2>
        {op.record === null && !reason && !op.busy && <TopUpDialog submit={op.topUp} />}
      </div>
      {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
      {op.record && (
        <>
          <p role="status">{(op.record.kind === "withdrawal_transfer" ? withdrawals : messages)[op.state]}</p>
          {op.record.kind === "withdrawal_transfer" && (
            <p>Provider fee: {op.feeCents === null ? "Unknown" : formatZMW(op.feeCents / 100)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={op.busy} onClick={op.check}>
              Check status
            </Button>
            {(op.state === "completed" || op.state === "failed") && (
              <Button disabled={op.busy} variant="outline" onClick={op.dismiss}>
                Dismiss result
              </Button>
            )}
          </div>
        </>
      )}
      {op.busy && <p role="status">Processing request…</p>}
      {op.error && <p role="alert">{op.error}</p>}
      <WalletDestinations op={op} balance={balance} enabled={!reason && op.record === null && !op.busy} />
    </section>
  );
}

function TopUpDialog({ submit }: { submit: ReturnType<typeof useWalletOperation>["topUp"] }) {
  const [amount, setAmount] = useState("");
  const choice = usePaymentChoice();
  const { payer, provider } = choice;
  const [review, setReview] = useState(false);
  const cents = topUpCents(amount);
  const valid = cents !== null && checkoutPayerPhoneValid(payer) && provider;
  return (
    <Dialog onOpenChange={() => setReview(false)}>
      <DialogTrigger asChild>
        <Button>Top up</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{review ? "Confirm top-up" : "Top up your wallet"}</DialogTitle>
        <DialogDescription>Approve the request on your phone to add money to your wallet.</DialogDescription>
        {review && valid ? (
          <>
            <p className="break-words">
              Request{" "}
              <strong>
                ZMW {String(Math.floor(cents / 100))}.{String(cents % 100).padStart(2, "0")}
              </strong>{" "}
              from <strong className="whitespace-pre-wrap">{payer.trim()}</strong> on{" "}
              {{ mtn: "MTN", airtel: "Airtel", zamtel: "Zamtel" }[provider]}?
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setReview(false)}>
                Edit details
              </Button>
              <Button onClick={() => void submit(amount, payer.trim(), provider)}>Confirm top-up</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <Label htmlFor="amount">Amount (ZMW)</Label>
            <Input id="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {amount && !cents && (
              <p role="alert">Enter a positive amount with up to two decimal places that can be stored exactly.</p>
            )}
            <MobileMoneyFields choice={choice} />
            <DialogFooter>
              <Button disabled={!valid} onClick={() => setReview(true)}>
                Review top-up
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
