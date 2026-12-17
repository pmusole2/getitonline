import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ReplyHelp } from "./Pinkie";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api, active, type Case, nameOf, useSubmission } from "./shared";

export function DisputeChat({ dispute: d, userId }: { dispute: Case; userId: Case["buyerId"] }) {
  const messages = useQuery(api.messages.getMessages, { disputeId: d._id });
  const send = useMutation(api.messages.sendMessage);
  const [draft, setDraft] = useState("");
  const { busy, run, notice } = useSubmission();
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages?.length]);
  return (
    <section className="min-w-0 space-y-4 rounded-xl border bg-card p-5">
      <h2 className="font-semibold">Conversation</h2>
      <div ref={log} role="log" tabIndex={0} className="h-[45vh] space-y-3 overflow-y-auto">
        {!messages ? (
          <p>Loading conversation…</p>
        ) : !messages.length ? (
          <p>No messages yet.</p>
        ) : (
          messages.map((m) => {
            if (m.isSystemMessage)
              return (
                <p className="text-center text-sm text-muted-foreground" key={m._id}>
                  {m.content}
                </p>
              );
            const side =
              m.speakerSide ??
              (m.senderId === d.buyerId ? "buyer" : m.senderId === d.sellerId ? "seller" : "moderator");
            const mine = m.senderId === userId;
            return (
              <div
                key={m._id}
                className={`w-fit max-w-[90%] rounded-xl p-3 ${mine ? "ml-auto bg-primary text-primary-foreground" : "bg-muted"}`}
              >
                <p className="text-xs">
                  {mine ? "You" : nameOf(m.sender)} · {side} · {new Date(m.createdAt).toLocaleString()}
                </p>
                <p className="whitespace-pre-wrap">{m.content}</p>
              </div>
            );
          })
        )}
      </div>
      {active(d) ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const content = draft.trim();
            if (content)
              void run(async (current) => {
                await send({ disputeId: d._id, content });
                if (current()) setDraft("");
              }, "Message not sent. Try again.");
          }}
        >
          <Textarea
            aria-label="Message"
            placeholder="Write a message"
            value={draft}
            maxLength={2000}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <ReplyHelp disputeId={d._id} draft={draft} disabled={busy} insert={setDraft} />
          {notice && <p role="alert">{notice}</p>}
          <Button disabled={!draft.trim() || draft.length > 2000 || busy}>Send</Button>
        </form>
      ) : (
        <p>Conversation closed</p>
      )}
    </section>
  );
}
