import { useState } from "react";
import type { DisputeAnalysisReply, DisputeResolutionType } from "@gettitonline/shared";
import { useDisputeActions } from "@/hooks/useAiActions";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";
import { Button } from "@/components/ui/button";
import { type Case, useSubmission } from "./shared";

function useHelp() {
  const ai = useDisputeActions();
  const { runWithConsent, consentDialog } = useAiConsentGate(ai.subject);
  const { busy, notice, run } = useSubmission();
  function ask<T>(request: () => Promise<T>, show: (value: T) => void) {
    void runWithConsent(
      "dispute",
      () =>
        run(async (current) => {
          const result = await request();
          if (current() && ai.isCurrent()) show(result);
        }, "Pinkie is unavailable. You can continue manually."),
      () => {},
    );
  }
  return {
    ai,
    ask,
    busy,
    feedback: (
      <>
        {consentDialog}
        {(busy || notice) && <p role="status">{busy ? "Asking Pinkie…" : notice}</p>}
      </>
    ),
  };
}

export function ReplyHelp({
  disputeId,
  draft,
  disabled,
  insert,
}: {
  disputeId: string;
  draft: string;
  disabled: boolean;
  insert: (text: string) => void;
}) {
  const { ai, ask, busy, feedback } = useHelp();
  const [options, setOptions] = useState<string[]>([]);
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        variant="outline"
        disabled={busy || !draft.trim() || disabled}
        onClick={() =>
          ask(
            () => ai.rephrase({ disputeId, message: draft }),
            (r) => setOptions([r.rephrased]),
          )
        }
      >
        Rephrase
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={busy || disabled}
        onClick={() =>
          ask(
            () => ai.suggest({ disputeId }),
            (r) => setOptions(r.suggestions),
          )
        }
      >
        Suggest replies
      </Button>
      {feedback}
      {!!options.length && <p className="w-full text-sm">Choose a Pinkie suggestion to replace your draft</p>}
      {options.map((text, i) => (
        <button
          type="button"
          className="w-full rounded-md border p-2 text-left hover:bg-muted"
          key={i}
          disabled={disabled}
          onClick={() => {
            insert(text);
            setOptions([]);
          }}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Analysis({ dispute, enabled }: { dispute: Case; enabled: boolean }) {
  const disputeId = dispute._id;
  const { ai, ask, busy, feedback } = useHelp();
  const [result, show] = useState<DisputeAnalysisReply>();
  return (
    <div className="space-y-2 text-sm">
      {enabled && (
        <Button variant="outline" disabled={busy} onClick={() => ask(() => ai.analyze({ disputeId }), show)}>
          Analyze with Pinkie
        </Button>
      )}
      {!result && dispute.aiSummary && (
        <>
          <h3 className="font-semibold">Saved Pinkie analysis · Advisory only</h3>
          <p>{dispute.aiSummary}</p>
          {dispute.aiSuggestions?.map((suggestion, i) => <p key={i}>{suggestion}</p>)}
        </>
      )}
      {feedback}
      {result && (
        <>
          <h3 className="font-semibold">Advisory only · {result.riskLevel} risk</h3>
          <p>{result.summary}</p>
          <p>Buyer · {result.keyPoints.buyerClaims.join(" ")}</p>
          <p>Seller · {result.keyPoints.sellerClaims.join(" ")}</p>
          {result.suggestedResolutions.map((r, i) => (
            <p key={i}>
              {r.type.replaceAll("_", " ")} · {r.description}
            </p>
          ))}
          <p>{result.recommendedAction}</p>
          <p>{result.additionalNotes}</p>
        </>
      )}
    </div>
  );
}

export function DraftHelp({
  decision,
  insert,
}: {
  decision: { disputeId: string; resolutionType: DisputeResolutionType; refundAmount?: number };
  insert: (text: string) => void;
}) {
  const { ai, ask, busy, feedback } = useHelp();
  const [draft, show] = useState("");
  return (
    <>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          ask(
            () => ai.draft(decision),
            (r) => show(r.message),
          )
        }
      >
        Draft with Pinkie
      </Button>
      {feedback}
      {draft && (
        <>
          <p className="whitespace-pre-wrap text-sm">{draft}</p>
          <Button
            variant="outline"
            onClick={() => {
              insert(draft);
              show("");
            }}
          >
            Use as notes
          </Button>
        </>
      )}
    </>
  );
}
