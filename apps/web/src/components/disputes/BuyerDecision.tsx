import { useLayoutEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { api, active, caseChanged, type Case, useSubmission } from "./shared";

const choices = {
  received_item: "I received the item",
  issue_resolved: "The seller resolved the issue",
  agreed_refund: "We agreed on a refund",
  withdraw: "Withdraw dispute",
};
type Choice = keyof typeof choices;

export function BuyerDecision({ dispute: d }: { dispute: Case }) {
  const submission = useSubmission();
  const available = active(d) && !d.resolution;
  if (!available && !submission.notice) return null;
  return (
    <div className="grid gap-2 border-t pt-4">
      {available && <h2 className="font-semibold">Resolve dispute</h2>}
      {submission.notice && <p role="status">{submission.notice}</p>}
      {available && <DecisionControls key={JSON.stringify([d.status, d.moderatorId])} dispute={d} submission={submission} />}
    </div>
  );
}

function DecisionControls({
  dispute: d,
  submission,
}: {
  dispute: Case;
  submission: ReturnType<typeof useSubmission>;
}) {
  const resolve = useMutation(api.disputes.buyerResolveDispute);
  const [decision, setDecision] = useState<{ choice: Choice } | null>(null);
  const pending = useRef(decision);
  const { busy, run, setNotice } = submission;
  const notify = useRef(setNotice);
  useLayoutEffect(
    () => () => {
      if (pending.current) notify.current(caseChanged);
      pending.current = null;
    },
    [],
  );
  const choice = decision?.choice;
  function choose(value: Choice | null) {
    pending.current = value ? { choice: value } : null;
    setDecision(pending.current);
  }
  const failure = "Resolution not confirmed. Check the case or contact support.";
  function confirm() {
    if (!choice || pending.current !== decision) return;
    pending.current = null;
    void run(async (current) => {
      choose(null);
      const result = await resolve({ disputeId: d._id, resolutionType: choice });
      if (!current()) return;
      if (
        !result ||
        result._id !== d._id ||
        result.orderId !== d.orderId ||
        result.escrowId !== d.escrowId ||
        result.buyerId !== d.buyerId ||
        result.sellerId !== d.sellerId
      ) {
        setNotice(failure);
      } else if ("accountingOutcome" in result && result.accountingOutcome === "review") {
        setNotice("Accounting needs review. The resolution and money movement are not confirmed.");
      } else if (
        choice === "agreed_refund" &&
        !("accountingOutcome" in result) &&
        result.status === "in_discussion" &&
        !result.resolution
      ) {
        setNotice("Support must process the agreement. No refund is confirmed yet.");
      } else if (
        choice !== "agreed_refund" &&
        "accountingOutcome" in result &&
        result.accountingOutcome === "applied" &&
        result.status === "resolved" &&
        result.resolution?.type === "mutual_agreement" &&
        result.resolution.resolvedBy === d.buyerId
      ) {
        setNotice("Dispute resolved. Payment released to the seller.");
      } else setNotice(failure);
    }, failure);
  }
  return (
    <>
      {(Object.keys(choices) as Choice[]).map((key) => (
        <Button
          key={key}
          variant="outline"
          disabled={busy}
          onClick={() => {
            setNotice("");
            choose(key);
          }}
        >
          {choices[key]}
        </Button>
      ))}
      <AlertDialog
        open={!!choice}
        onOpenChange={(open) => {
          if (!busy && !open) choose(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>{choice && choices[choice]}</AlertDialogTitle>
          <AlertDialogDescription>
            {choice === "agreed_refund"
              ? "Support must process this agreement before any refund is credited to your marketplace wallet. This does not issue a refund."
              : "This requests release of your payment to the seller and, if applied, completes the order and resolves the dispute. Accounting may require review."}
          </AlertDialogDescription>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button disabled={busy} onClick={confirm}>
              Confirm decision
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
