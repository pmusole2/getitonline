import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatZMW } from "@gettitonline/shared";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ROUTES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { SafetyMenu } from "./SafetyMenu";

export type Participants = {
  conversationId: Id<"conversations">;
  userId: Id<"users">;
};

export function Thread({ conversationId, userId }: Participants) {
  const args = { conversationId, viewerId: userId };
  const thread = useQuery(api.conversations.getConversation, args);
  const messages = useQuery(
    api.conversations.getConversationMessages,
    thread ? { ...args, limit: 100 } : "skip",
  );
  const markRead = useMutation(api.conversations.markConversationRead);
  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const latest = messages?.at(-1);
  const latestId = latest?._id;
  const unread =
    thread?.buyerId === userId
      ? thread.buyerUnreadCount
      : thread?.sellerUnreadCount;
  // The API takes the oldest 100. Never acknowledge messages outside that window.
  const truncated =
    messages?.length === 100 &&
    (thread?.lastMessageAt ?? 0) > (latest?.createdAt ?? 0);
  useEffect(() => {
    if (viewport.current && (follow.current || latest?.senderId === userId))
      viewport.current.scrollTop = viewport.current.scrollHeight;
  }, [latestId, latest?.senderId, userId]);
  useEffect(() => {
    if (!unread || !latestId || truncated || typeof document === "undefined")
      return;
    function read() {
      if (document.visibilityState === "visible")
        void markRead({ userId, conversationId }).catch(() => {
          /* Keep the unread badge on failure. */
        });
    }
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [unread, latestId, truncated, markRead, userId, conversationId]);
  if (thread === null) return <p className="p-6">Conversation unavailable.</p>;
  if (!thread || !messages) return <p className="p-6">Loading messages…</p>;
  const other = thread.buyerId === userId ? thread.seller : thread.buyer;
  const blocked = thread.status === "blocked";
  return (
    <>
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">
            {other ? `${other.firstName} ${other.lastName}` : "Unknown user"}
          </h2>
          {thread.product ? (
            <Link
              className="mt-1 flex gap-2 rounded-md bg-muted px-3 py-2 text-sm hover:underline"
              href={ROUTES.PRODUCT(thread.productId)}
            >
              <span className="truncate">{thread.product.title}</span>
              <span className="shrink-0">
                {formatZMW(thread.product.price)}
              </span>
            </Link>
          ) : (
            "Product unavailable"
          )}
        </div>
        <SafetyMenu
          userId={userId}
          conversationId={conversationId}
          blocked={blocked}
        />
      </div>
      <div
        ref={viewport}
        role="log"
        aria-label="Messages"
        tabIndex={0}
        className="flex-1 overflow-y-auto bg-muted/25 p-4"
        onScroll={({ currentTarget: el }) => {
          follow.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}
      >
        {!messages.length && (
          <p className="text-center text-sm text-muted-foreground">
            No messages yet. Start the conversation!
          </p>
        )}
        {messages.map((message, index) => {
          const own = message.senderId === userId;
          const prior = messages[index - 1];
          const date = new Date(message.createdAt);
          return (
            <div key={message._id}>
              {(!prior ||
                new Date(prior.createdAt).toDateString() !==
                  date.toDateString()) && (
                <p className="my-4 text-center text-xs text-muted-foreground">
                  {date.toLocaleDateString()}
                </p>
              )}
              <div
                className={cn(
                  "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm [overflow-wrap:anywhere]",
                  prior?.senderId === message.senderId ? "mt-1" : "mt-4",
                  message.isSystemMessage
                    ? "mx-auto text-muted-foreground"
                    : own
                      ? "ml-auto rounded-br-sm bg-primary text-primary-foreground"
                      : "rounded-bl-sm border bg-card",
                )}
              >
                <span className="sr-only">
                  {own ? "You" : other?.firstName} ·{" "}
                </span>
                {message.content}
                <time className="mt-1 block text-right text-xs opacity-80">
                  {date.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
            </div>
          );
        })}
        {truncated && (
          <p role="status" className="mt-4 text-center text-sm">
            Only the first 100 messages are available. Newer messages are
            missing, so this chat cannot be marked as read here.
          </p>
        )}
      </div>
      {blocked ? (
        <p className="border-t p-4 text-center">
          This conversation has been blocked.
        </p>
      ) : (
        <Composer userId={userId} conversationId={conversationId} />
      )}
    </>
  );
}

function Composer({ conversationId, userId }: Participants) {
  const send = useMutation(api.conversations.sendConversationMessage);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  async function submit() {
    const content = draft.trim();
    if (!content || locked.current || draft.length > 2000) return;
    locked.current = true;
    setSending(true);
    setFailed(false);
    try {
      await send({ conversationId, senderId: userId, content });
      setDraft("");
    } catch {
      setFailed(true);
    } finally {
      locked.current = false;
      setSending(false);
    }
  }
  return (
    <form
      className="border-t p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {failed && (
        <p role="alert" className="mb-2 text-sm text-destructive">
          Message not sent. Try again.
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          aria-label="Message"
          placeholder="Write a message…"
          className="max-h-32 min-h-10 resize-none"
          rows={1}
          value={draft}
          readOnly={sending}
          maxLength={2000}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              if (!event.repeat) void submit();
            }
          }}
        />
        <Button type="submit" disabled={sending || !draft.trim()}>
          {sending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
  );
}
