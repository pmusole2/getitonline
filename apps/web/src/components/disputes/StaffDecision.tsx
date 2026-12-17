import { useLayoutEffect, useRef, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
import { api, active, caseChanged, disputeFailure, type Case, useSubmission } from "./shared";
import { Analysis, DraftHelp } from "./Pinkie";

const labels = { no_refund: "No refund", partial_refund: "Partial refund", full_refund: "Full refund" };
type Outcome = keyof typeof labels;

// Match escrowAccounting's decimal grammar and require a lossless trip through the numeric API.
function cents(text: string) {
  if (text.length > 32 || !/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  const value = Number(whole + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function refundDecision(outcome: Outcome, gross: number, text: string) {
  const limit = cents(String(gross));
  if (!limit) return null;
  const value = outcome === "partial_refund" ? cents(text.trim()) : outcome === "full_refund" ? limit : 0;
  if (value === null || value > limit || (value && cents(String(value / 100)) !== value)) return null;
  const amount = Math.floor(value / 100) + "." + String(value % 100).padStart(2, "0");
  return {
    label: labels[outcome] + " · ZMW " + amount,
    args: { resolutionType: outcome, ...(outcome === "partial_refund" ? { refundAmount: value / 100 } : {}) },
  };
}

function version(d: Case, includeTimestamp = true) {
  return JSON.stringify([
    d._id,
    d.status,
    includeTimestamp && d.updatedAt,
    d.moderatorId,
    !!d.resolution,
    d.order?.status,
    d.escrow?.status,
    d.escrow?.updatedAt,
    d.escrow?.grossAmount,
  ]);
}

type Props = { dispute: Case; userId: Case["buyerId"] };

export function StaffDecision({ dispute: d, userId }: Props) {
  const assign = useMutation(api.disputes.assignModerator);
  const update = useMutation(api.disputes.updateDisputeStatus);
  const submission = useSubmission();
  const { busy, run, notice } = submission;
  const [uncertain, setUncertain] = useState(false);
  const disputeId = d._id;
  const failure = "Change not confirmed. Check the live case before continuing.";
  return (
    <div className="grid min-w-0 gap-3 border-t pt-4">
      <h2 className="font-semibold">Staff review</h2>
      {notice && <p role="status">{notice}</p>}
      <Analysis dispute={d} enabled={!uncertain && active(d) && !d.resolution} />
      {uncertain ? (
        <Button onClick={() => window.location.reload()}>Reload live case</Button>
      ) : d.status === "resolved" ? (
        <Button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await update({ disputeId, status: "closed" });
            }, failure)
          }
        >
          Close resolved dispute
        </Button>
      ) : (
        active(d) &&
        !d.resolution && (
          <>
            {d.moderatorId !== userId && (
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await assign({ disputeId, moderatorId: userId });
                  }, failure)
                }
              >
                Assign to me
              </Button>
            )}
            {d.status === "open" && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await update({ disputeId, status: "in_discussion" });
                  }, failure)
                }
              >
                Start discussion
              </Button>
            )}
            <Resolution
              dispute={d}
              key={version(d, false)}
              submission={submission}
              onUnknown={() => setUncertain(true)}
            />
          </>
        )
      )}
    </div>
  );
}

function Resolution({
  dispute: d,
  submission,
  onUnknown,
}: {
  dispute: Case;
  submission: ReturnType<typeof useSubmission>;
  onUnknown: () => void;
}) {
  const client = useConvex();
  const resolve = useMutation(api.disputes.resolveDispute);
  const [outcome, select] = useState<Outcome | "">("");
  const [amount, setAmount] = useState("");
  const [{ notes, generated }, setNotes] = useState({ notes: "", generated: false });
  function clearDraft() {
    if (generated) setNotes({ notes: "", generated: false });
  }
  const [snapshot, setSnapshot] = useState<{ version: string } | null>(null);
  const open = snapshot?.version === version(d);
  const pending = useRef(snapshot);
  const { busy, run, setNotice } = submission;
  const notify = useRef(setNotice);
  useLayoutEffect(
    () => () => {
      if (pending.current) notify.current(caseChanged);
      pending.current = null;
    },
    [d.updatedAt],
  );
  const disputeId = d._id;
  const gross = d.escrow?.grossAmount;
  const decision = outcome && gross && refundDecision(outcome, gross, amount);
  const failure = "Resolution unconfirmed. Reload to check the live status before trying again.";
  function confirm() {
    if (!open || pending.current !== snapshot || !decision || !notes.trim()) return;
    void run(async (current) => {
      try {
        const latest = await client.query(api.disputes.getDispute, { disputeId });
        if (!current() || pending.current !== snapshot) return;
        pending.current = null;
        setSnapshot(null);
        if (!latest || version(latest) !== version(d)) {
          setNotice("Case changed. Reload and review the new details.");
          onUnknown();
          return;
        }
        const result = await resolve({ disputeId, ...decision.args, notes: notes.trim() });
        if (!current()) return;
        if (result?.accountingOutcome === "review") {
          setNotice("Not resolved, held for review. No payment confirmed.");
        } else if (
          result?.accountingOutcome === "applied" &&
          result._id === disputeId &&
          result.status === "resolved" &&
          result.resolution?.type === outcome
        ) {
          setNotice("Dispute resolved. " + decision.label);
        } else throw Error();
      } catch (error) {
        if (current()) {
          onUnknown();
          setNotice(disputeFailure(error, failure));
        }
      }
    }, failure);
  }
  return (
    <fieldset disabled={busy} className="grid min-w-0 gap-3">
      <legend className="mb-2 font-semibold">Resolution</legend>
      {Object.entries(labels).map(([type, label]) => (
        <label key={type} className="flex items-center gap-2">
          <input
            type="radio"
            name="resolution"
            checked={outcome === type}
            onChange={() => {
              clearDraft();
              select(type as Outcome);
            }}
          />
          {label}
        </label>
      ))}
      {outcome === "partial_refund" && (
        <label>
          Refund in ZMW (up to {gross})
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              clearDraft();
            }}
          />
          {!decision && (
            <span className="text-sm">Enter a positive amount within escrow, up to two decimal places.</span>
          )}
        </label>
      )}
      {outcome && !gross && <p>Escrow amount unavailable. Check the order.</p>}
      {!!decision && (
        <>
          <DraftHelp
            key={decision.label}
            decision={{ disputeId, ...decision.args }}
            insert={(notes) => setNotes({ notes, generated: true })}
          />
          <label>
            Resolution notes shared with both parties
            <Textarea value={notes} onChange={(e) => setNotes({ notes: e.target.value, generated: false })} />
          </label>
          <Button
            disabled={!notes.trim()}
            onClick={() => {
              pending.current = { version: version(d) };
              setSnapshot(pending.current);
            }}
          >
            Review decision
          </Button>
          <AlertDialog
            open={open}
            onOpenChange={(value) => {
              if (!busy && !value) {
                pending.current = null;
                setSnapshot(null);
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogTitle>{decision.label}</AlertDialogTitle>
              <AlertDialogDescription>
                Settle escrow and send these notes? This decision is final.
              </AlertDialogDescription>
              <p className="max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
                {notes.trim()}
              </p>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
                <Button disabled={busy} onClick={confirm}>
                  Confirm resolution
                </Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </fieldset>
  );
}
