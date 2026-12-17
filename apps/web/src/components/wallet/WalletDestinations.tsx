"use client";

import { useState } from "react";
import { checkoutPayerPhoneValid } from "@gettitonline/shared";
import { resolved, type Destination } from "@/hooks/useWalletDestinations";
import { topUpCents, type useWalletOperation } from "@/hooks/useWalletOperation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MobileMoneyFields, usePaymentChoice } from "@/components/orders/PaymentChoice";

type Operation = ReturnType<typeof useWalletOperation>;

function Details({ account: a }: { account: Destination }) {
  return (
    <div className="min-w-0 break-words text-sm">
      <p className="font-medium">
        {a.type === "mobile_money"
          ? `Mobile money · ${a.operator.toUpperCase()} · ${a.phone}`
          : `Bank account · ${a.bankName ?? a.bankId} · ${a.accountNumber}`}
      </p>
      <p className="text-muted-foreground">{a.accountName ?? "Account holder name could not be shown."}</p>
    </div>
  );
}

export function WalletDestinations({
  op,
  balance,
  enabled,
}: {
  op: Operation;
  balance: number | null;
  enabled: boolean;
}) {
  const { accounts, notice, loading, retry } = op.destinations;
  return (
    <div className="space-y-3 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Withdrawal destinations</h3>
        {accounts && !op.busy && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" disabled={loading} onClick={retry}>
              Reload list
            </Button>
            <AddDestination destinations={op.destinations} />
          </div>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {accounts === undefined ? (
        <p role="status">Loading saved destinations…</p>
      ) : accounts === null ? (
        <p role="alert">
          Could not load destinations.{" "}
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        </p>
      ) : accounts.length === 0 ? (
        <p className="text-sm text-muted-foreground">Add a mobile number or bank account to withdraw money.</p>
      ) : (
        <ul className="divide-y">
          {accounts.map((a) => (
            <li key={a.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              {resolved(a) ? (
                <>
                  <Details account={a} />
                  {enabled && balance !== null && balance > 0 && !loading && (
                    <Withdraw op={op} account={a} balance={balance} />
                  )}
                </>
              ) : (
                <p className="break-all text-sm">
                  {a.type === "mobile_money" ? "Mobile money " + a.phone : "Bank account " + a.accountNumber} · Add
                  again to verify this destination.
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {enabled && !balance && (
        <p className="text-sm">
          {balance === 0 ? "No balance available to withdraw." : "Could not verify your balance. Contact support."}
        </p>
      )}
    </div>
  );
}

function AddDestination({ destinations }: { destinations: Operation["destinations"] }) {
  const { banks, register, loadBanks, loading, notice } = destinations;
  const [bank, setBank] = useState(false);
  const [bankId, setBankId] = useState("");
  const [number, setNumber] = useState("");
  const [open, setOpen] = useState(false);
  const choice = usePaymentChoice();
  const { provider, payer } = choice;
  const valid = bank ? bankId && number.trim() : provider && checkoutPayerPhoneValid(payer);
  function save() {
    if (!valid || loading) return;
    setOpen(false);
    if (bank) void register({ type: "bank_account", bankId, accountNumber: number.trim() });
    else if (provider) void register({ type: "mobile_money", phone: payer.trim(), operator: provider });
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" disabled={loading}>
          Add destination
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>Add destination</DialogTitle>
        <DialogDescription>
          The provider will look up the account holder. Saving a destination does not withdraw money.
        </DialogDescription>
        <Label htmlFor="method">Destination type</Label>
        <select
          className="rounded-md border bg-background p-2"
          id="method"
          value={bank ? "bank" : "mobile"}
          onChange={(e) => {
            setBank(e.target.value === "bank");
            if (e.target.value === "bank" && !banks) void loadBanks();
          }}
        >
          <option value="mobile">Mobile money</option>
          <option value="bank">Bank account</option>
        </select>
        {!bank ? (
          <MobileMoneyFields choice={choice} label="Destination phone number" />
        ) : loading ? (
          <p role="status">Loading banks…</p>
        ) : !banks?.length ? (
          <>
            <p role="alert">{notice || "No banks available."}</p>
            <Button onClick={loadBanks}>Reload banks</Button>
          </>
        ) : (
          <>
            <Label htmlFor="bank">Bank</Label>
            <select
              id="bank"
              className="min-w-0 rounded-md border bg-background p-2"
              value={bankId}
              onChange={(e) => setBankId(e.target.value)}
            >
              <option value="">Select a bank</option>
              {banks.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <Label htmlFor="account">Account number</Label>
            <Input id="account" autoComplete="off" value={number} onChange={(e) => setNumber(e.target.value)} />
          </>
        )}
        <DialogFooter>
          <Button disabled={!valid || loading} onClick={save}>
            Verify and save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Withdraw({ op, account, balance }: { op: Operation; account: Destination; balance: number }) {
  const [amount, setAmount] = useState("");
  const [review, setApproval] = useState<{ account: Destination; cents: number }>();
  const approval = review?.account === account ? review.cents : undefined;
  const cents = topUpCents(amount);
  const valid = cents !== null && cents <= balance;
  return (
    <Dialog onOpenChange={() => setApproval(undefined)}>
      <DialogTrigger asChild>
        <Button>Withdraw</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{approval && valid ? "Confirm withdrawal" : "Withdraw from wallet"}</DialogTitle>
        <DialogDescription>Check the destination carefully. The provider fee will appear when available.</DialogDescription>
        <Details account={account} />
        {approval && valid ? (
          <>
            <p>
              Withdraw{" "}
              <strong>
                ZMW {Math.floor(approval / 100)}.{String(approval % 100).padStart(2, "0")}
              </strong>{" "}
              to this destination?
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => setApproval(undefined)}>
                Edit amount
              </Button>
              <Button onClick={() => void op.withdraw(approval, account)}>Confirm withdrawal</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <Label htmlFor="withdraw-amount">Amount (ZMW)</Label>
            <Input
              id="withdraw-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => {
                setApproval(undefined);
                setAmount(e.target.value);
              }}
            />
            {amount && !valid && (
              <p role="alert">
                {cents
                  ? "Amount exceeds your available balance."
                  : "Enter a positive amount with up to two decimal places."}
              </p>
            )}
            <Button disabled={!valid} onClick={() => valid && setApproval({ account, cents })}>
              Review withdrawal
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
