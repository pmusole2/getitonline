"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { formatZMW } from "@gettitonline/shared";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import type { AccountUser } from "@/hooks/useAccountAccess";
import { usePaymentAvailability } from "@/hooks/usePaymentAvailability";
import { useWalletCheckout } from "@/hooks/useWalletCheckout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PaymentChoice,
  PaymentRecovery,
  usePaymentChoice,
} from "./PaymentChoice";

export function PendingPayment({
  order,
  user,
}: {
  order: Doc<"orders">;
  user: AccountUser;
}) {
  const available = usePaymentAvailability() === "available";
  const pending = order.status === "pending_payment";
  const address = order.shippingAddress;
  const complete = [
    address.street,
    address.city,
    address.province,
    address.country,
    address.phone,
  ].every((field) => field?.trim());
  const ready = pending && !order.operationId && complete;
  const wallet = useQuery(
    api.wallet.getWallet,
    ready ? { userId: user._id } : "skip",
  );
  const methods = useQuery(
    api.delivery.listDeliveryMethods,
    ready ? {} : "skip",
  );
  const quotes = useQuery(
    api.delivery.calculateDeliveryQuote,
    ready
      ? {
          city: address.city,
          province: address.province,
          subtotal: order.subtotal,
          weightKg: 0,
        }
      : "skip",
  );
  const [override, setOverride] = useState<{ method: string; point: string }>();
  const methodId = override?.method ?? order.deliveryMethodId;
  const pointId = override?.point ?? order.pickupPointId;
  const eligible = methods?.filter(
    (m) => m.isActive && quotes?.some((q) => q.methodId === m._id),
  );
  const method = eligible?.find((m) => m._id === methodId);
  const pickup = method?.type === "pickup";
  const points = useQuery(
    api.delivery.listPickupPoints,
    pickup ? (method.zoneId ? { zoneId: method.zoneId } : {}) : "skip",
  )?.filter(
    (p) => p.isActive && (!method?.zoneId || p.zoneId === method.zoneId),
  );
  const point = points?.find((p) => p._id === pointId);
  const valid =
    ready &&
    methods &&
    quotes &&
    (methodId ? method : quotes.length === 0) &&
    (pickup ? point : !pointId);
  const [promo, setPromo] = useState<string>();
  const promoCode = (promo ?? order.promoCode)?.trim();
  const choice = usePaymentChoice(user.phone);
  const checkout = useWalletCheckout({
    owner: `${user.clerkId}/${user._id}`,
    cartIdentity: JSON.stringify(order),
    mergeReady: true,
    selectors: valid
      ? {
          source: "pending_orders",
          orderIds: [order._id],
          shippingAddress: address,
          deliveryMethodId: method?._id,
          pickupPointId: point?._id,
          promoCode,
        }
      : null,
    available,
    balance: wallet?.balance,
    mobileMoney: choice.mobileMoney,
  });
  const quote = checkout.quote;
  const showError =
    pending ||
    checkout.errorCode === "order_not_pending" ||
    checkout.errorCode === "evidence_review";
  const recovery = (
    <PaymentRecovery
      checkout={showError ? checkout : { ...checkout, error: null }}
      paymentsAvailable={available}
      orderId={order._id}
    />
  );
  if (
    checkout.completed?.orderId === order._id &&
    checkout.outcome === "success"
  ) {
    return recovery;
  }
  if (!pending) {
    return checkout.retained?.record.orderId === order._id ||
      checkout.completed?.orderId ||
      (!checkout.retained && showError && checkout.error)
      ? recovery
      : null;
  }
  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5 text-sm wrap-anywhere">
      <h2 className="text-lg font-semibold">Complete payment</h2>
      {recovery}
      {!available && <p>Payments are temporarily unavailable.</p>}
      {available &&
        checkout.reviewOrderId !== order._id &&
        !checkout.blocked &&
        !checkout.retained &&
        (order.operationId ? (
          <p>
            A payment is already linked to this order. Contact support before
            paying again.
          </p>
        ) : !complete ? (
          <p>
            Contact support to correct the incomplete saved address before
            paying.
          </p>
        ) : !methods || !quotes ? (
          <p>Checking delivery…</p>
        ) : (
          <>
            <fieldset className="flex flex-wrap gap-2">
              <legend className="mb-2">Delivery</legend>
              {quotes.length === 0 && (
                <Button
                  variant="outline"
                  aria-pressed={!methodId && !pointId}
                  onClick={() => setOverride({ method: "", point: "" })}
                >
                  Seller delivery
                </Button>
              )}
              {eligible?.map((m) => (
                <Button
                  className="h-auto max-w-full whitespace-normal py-2"
                  key={m._id}
                  variant={method === m ? "default" : "outline"}
                  aria-pressed={method === m}
                  onClick={() => setOverride({ method: m._id, point: "" })}
                >
                  {m.name}
                </Button>
              ))}
            </fieldset>
            {pickup && (
              <fieldset className="flex flex-wrap gap-2">
                <legend className="mb-2">Pickup point</legend>
                {points?.map((p) => (
                  <Button
                    className="h-auto max-w-full whitespace-normal py-2"
                    key={p._id}
                    variant={point === p ? "default" : "outline"}
                    aria-pressed={point === p}
                    onClick={() =>
                      setOverride({ method: method._id, point: p._id })
                    }
                  >
                    {p.name}
                  </Button>
                ))}
              </fieldset>
            )}
            {!valid && (
              <p>
                Correct the saved delivery method or pickup point before paying.
              </p>
            )}
            <label className="block">
              Promo code
              <Input
                value={promo ?? order.promoCode ?? ""}
                onChange={(e) => setPromo(e.target.value)}
              />
            </label>
            {checkout.quoteError ? (
              <p role="alert">{checkout.quoteError}</p>
            ) : valid && !quote ? (
              <p>Checking current total…</p>
            ) : null}
            {quote && (
              <>
                {quote.totalAmountCents !==
                  Math.round(order.totalAmount * 100) && (
                  <p role="status">
                    The total has changed. Review the current quote before
                    paying.
                  </p>
                )}
                <div className="space-y-1 border-y py-3">
                  {quote.lines.map((line, index) => (
                    <p key={index}>
                      {line.title} × {line.quantity} ·{" "}
                      {formatZMW(line.lineTotalCents / 100)}
                    </p>
                  ))}
                  <p>
                    {quote.delivery.name} ·{" "}
                    {formatZMW(quote.shippingCents / 100)}
                  </p>
                  <p>Discount · {formatZMW(quote.discountCents / 100)}</p>
                  <p>
                    Platform fee · {formatZMW(quote.platformFeeCents / 100)}
                  </p>
                  <p className="font-semibold">
                    Current total · {formatZMW(quote.totalAmountCents / 100)}
                  </p>
                </div>
                <PaymentChoice
                  choice={choice}
                  quote={quote}
                  balance={wallet?.balance}
                />
                <Button
                  className="w-full"
                  disabled={!checkout.canApprove}
                  onClick={
                    checkout.approved
                      ? () => void checkout.submit()
                      : checkout.approve
                  }
                >
                  {checkout.approved ? "Pay" : "Approve"}{" "}
                  {formatZMW(quote.totalAmountCents / 100, {
                    minimumFractionDigits: 2,
                  })}
                </Button>
              </>
            )}
          </>
        ))}
    </section>
  );
}
