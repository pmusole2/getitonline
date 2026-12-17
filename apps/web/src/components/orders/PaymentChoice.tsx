"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  formatZMW,
  detectProvider,
  checkoutPayerPhoneValid,
  type MobileMoneyProvider,
} from "@gettitonline/shared";
import { ROUTES } from "@/lib/constants";
import {
  walletBalanceCents,
  type CheckoutQuote,
} from "@/lib/walletCheckoutState";
import type { WalletCheckoutState } from "@/hooks/useWalletCheckout";

export function usePaymentChoice(phone?: string) {
  const [mobile, setMobile] = useState(false);
  const [payer, setPayer] = useState(phone ?? "");
  const [provider, setProvider] = useState<MobileMoneyProvider | null>(() =>
    detectProvider(payer),
  );

  return {
    mobile,
    setMobile,
    payer,
    setPayer,
    provider,
    setProvider,
    mobileMoney: mobile ? { phone: payer, operator: provider } : undefined,
  };
}

export function MobileMoneyFields({
  choice,
  label = "Payer phone number",
}: {
  label?: string;
  choice: ReturnType<typeof usePaymentChoice>;
}) {
  const { payer, setPayer, provider, setProvider } = choice;
  return (
    <>
      <Label htmlFor="payer">{label}</Label>
      <Input
        id="payer"
        type="tel"
        autoComplete="off"
        value={payer}
        onChange={(event) => {
          setPayer(event.target.value);
          setProvider(detectProvider(event.target.value));
        }}
      />
      {!checkoutPayerPhoneValid(payer) && (
        <p role="alert">
          Use 5–32 characters. Only digits, spaces and plus signs are allowed.
        </p>
      )}
      <RadioGroup
        aria-label="Mobile network"
        className="flex flex-wrap gap-4"
        value={provider ?? ""}
        onValueChange={(value) => {
          if (value === "mtn" || value === "airtel" || value === "zamtel") {
            setProvider(value);
          }
        }}
      >
        {(["mtn", "airtel", "zamtel"] as const).map((network) => (
          <div key={network} className="flex items-center gap-2">
            <RadioGroupItem value={network} id={network} />
            <Label htmlFor={network}>
              {
                {
                  mtn: "MTN",
                  airtel: "Airtel",
                  zamtel: "Zamtel",
                }[network]
              }
            </Label>
          </div>
        ))}
      </RadioGroup>
      {!provider && <p>Choose your mobile network.</p>}
    </>
  );
}

export function PaymentChoice({
  choice,
  balance,
  quote,
}: {
  choice: ReturnType<typeof usePaymentChoice>;
  balance?: number;
  quote: CheckoutQuote | null;
}) {
  const { mobile, setMobile } = choice;
  const balanceCents = walletBalanceCents(balance);
  return (
    <>
      <RadioGroup
        aria-label="Payment method"
        value={mobile ? "mobile" : "wallet"}
        onValueChange={(value) => setMobile(value === "mobile")}
      >
        <div className="flex items-center gap-2">
          <RadioGroupItem id="wallet" value="wallet" />
          <Label htmlFor="wallet">Wallet</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem id="mobile" value="mobile" />
          <Label htmlFor="mobile">Mobile money</Label>
        </div>
      </RadioGroup>
      {mobile ? (
        <>
          <MobileMoneyFields choice={choice} />
          {quote?.totalAmountCents === 0 && (
            <p>Choose Wallet for a zero total.</p>
          )}
        </>
      ) : (
        <>
          <p>Current balance: {formatZMW(balance ?? 0)}</p>
          {quote &&
            (balanceCents === null ||
              balanceCents < quote.totalAmountCents) && (
              <p>
                Insufficient or unavailable wallet balance for this canonical
                quote.
              </p>
            )}
        </>
      )}
      <p>
        Payment is held in escrow. Approved refunds credit your marketplace
        wallet.
      </p>
    </>
  );
}

export function PaymentRecovery({
  checkout,
  paymentsAvailable,
  orderId,
}: {
  checkout: WalletCheckoutState;
  paymentsAvailable: boolean;
  orderId?: string;
}) {
  const previousOrder = checkout.retained?.record.orderId;
  const paidOrder = checkout.completed?.orderId;
  return (
    <>
      {checkout.retained && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle>
              {checkout.retained.record.kind === "checkout_collection"
                ? "Mobile money payment"
                : "Retained wallet checkout"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {checkout.retained.record.orderId !== orderId && (
              <p>
                Check the previous payment for{" "}
                {previousOrder ? (
                  <Link
                    className="underline"
                    href={ROUTES.ORDER(encodeURIComponent(previousOrder))}
                  >
                    another order
                  </Link>
                ) : (
                  "your cart"
                )}{" "}
                before starting this one.
              </p>
            )}
            {checkout.busy && checkout.approved ? (
              <p role="status">Sending payment request…</p>
            ) : checkout.failed ? (
              <p role="status">
                {previousOrder
                  ? "Payment failed or was cancelled. Dismiss this result to continue shopping."
                  : "Payment failed or was cancelled. Review your order before trying again."}
              </p>
            ) : checkout.status?.result === "review" ||
              (checkout.status?.result === "found" &&
                (checkout.status.reviewNeeded ||
                  checkout.status.application === "review")) ? (
              <p>Payment needs review. Contact support before paying again.</p>
            ) : checkout.status?.result === "found" &&
              checkout.retained.record.kind === "checkout_collection" &&
              checkout.status.kind === "checkout_collection" &&
              checkout.status.source ===
                (checkout.retained.record.source ?? "cart") &&
              checkout.status.requestId ===
                checkout.retained.record.requestId &&
              checkout.status.application === "pending" &&
              checkout.status.providerStatus === "pending" ? (
              <p>
                Waiting for approval. Approve the payment on your phone, then
                check status.
              </p>
            ) : (
              <p>
                Payment status is unknown. Do not pay again. Check status or
                contact support.
              </p>
            )}
            {checkout.status?.result === "found" && (
              <p>
                Fee:{" "}
                {checkout.status.feeCents === null
                  ? "Unknown"
                  : formatZMW(checkout.status.feeCents / 100)}
              </p>
            )}
            <Button
              onClick={() => void checkout.refresh()}
              disabled={checkout.busy}
            >
              Check status
            </Button>
            {checkout.failed && (
              <Button
                variant="outline"
                disabled={
                  checkout.busy || (!previousOrder && !paymentsAvailable)
                }
                onClick={() => void checkout.retry()}
              >
                {previousOrder
                  ? "Dismiss payment result"
                  : "Start a new attempt"}
              </Button>
            )}
          </CardContent>
        </Card>
      )}
      {checkout.error && (
        <p role="alert" className="mb-4 text-destructive">
          {checkout.error}
        </p>
      )}
      {checkout.outcome === "success" && (paidOrder || !orderId) && (
        <Card className="mb-6">
          <CardContent>
            <p>
              {paidOrder && paidOrder !== orderId
                ? "Payment completed for another order and accounting verified."
                : "Payment completed and accounting verified."}{" "}
              Approved refunds are credited to your marketplace wallet.
            </p>
            {paidOrder && paidOrder !== orderId ? (
              <Link
                className="underline"
                href={ROUTES.ORDER(encodeURIComponent(paidOrder))}
              >
                View the paid order
              </Link>
            ) : (
              <Link href={ROUTES.ORDERS}>View orders</Link>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
