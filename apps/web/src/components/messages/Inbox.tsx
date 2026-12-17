"use client";

import Image from "next/image";
import { formatZMW } from "@gettitonline/shared";
import Link from "next/link";
import { ArrowLeft, MessagesSquare } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Badge } from "@/components/ui/badge";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { Thread } from "./Thread";

export function Inbox({ id }: { id?: string }) {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user)
    return (
      <AccountAccessNotice
        access={access}
        heading="Messages"
        signInMessage="Sign in to see your messages."
        signInHref={`${ROUTES.SIGN_IN}?redirect_url=${encodeURIComponent(id ? ROUTES.CONVERSATION(id) : ROUTES.MESSAGES)}`}
      />
    );
  const userId = access.user._id;
  return (
    <div className="container py-4 lg:py-8">
      <div className="grid h-[calc(100dvh-9rem)] min-h-96 overflow-hidden rounded-xl border bg-card shadow-sm lg:grid-cols-[20rem_minmax(0,1fr)]">
        <aside
          className={cn(
            "min-h-0 overflow-y-auto lg:border-r",
            id && "hidden lg:block",
          )}
        >
          <h1 className="sticky top-0 border-b bg-card p-5 text-xl font-semibold">
            Messages
          </h1>
          <ConversationList userId={userId} selected={id} />
        </aside>
        {id ? (
          <section className="flex min-h-0 min-w-0 flex-col">
            <Link
              href={ROUTES.MESSAGES}
              className="flex items-center gap-2 border-b px-4 py-2 text-sm lg:hidden"
            >
              <ArrowLeft size={16} />
              All messages
            </Link>
            <Thread
              key={`${userId}:${id}`}
              conversationId={id as Id<"conversations">}
              userId={userId}
            />
          </section>
        ) : (
          <div className="hidden flex-col items-center justify-center gap-3 bg-muted/30 text-muted-foreground lg:flex">
            <MessagesSquare size={32} />
            Select a conversation
          </div>
        )}
      </div>
    </div>
  );
}

function ConversationList({
  userId,
  selected,
}: {
  userId: Id<"users">;
  selected?: string;
}) {
  const rows = useQuery(api.conversations.getUserConversations, { userId });
  if (!rows) return <p className="p-5">Loading conversations…</p>;
  if (!rows.length)
    return (
      <p className="p-5 text-sm text-muted-foreground">
        No conversations yet. Contact a seller from a product page to start one.
      </p>
    );
  return (
    <nav aria-label="Conversations">
      {rows.map((row) => {
        const other = row.otherUser;
        const time = new Date(row.lastMessageAt ?? row.createdAt);
        return (
          <Link
            key={row._id}
            href={ROUTES.CONVERSATION(row._id)}
            aria-current={selected === row._id ? "page" : undefined}
            className="block space-y-1 border-b p-4 text-sm hover:bg-muted aria-[current=page]:bg-accent"
          >
            {row.product?.images[0] && (
              <Image
                unoptimized
                src={row.product.images[0]}
                width={48}
                height={48}
                alt=""
                className="float-left mr-3 size-12 rounded object-cover"
              />
            )}
            <div className="flex items-center gap-2">
              <strong className="flex-1 truncate">
                {other
                  ? `${other.firstName} ${other.lastName}`
                  : "Unknown user"}
              </strong>
              <time className="text-xs text-muted-foreground">
                {time.toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {row.isBuyer ? "Buying" : "Selling"} ·{" "}
              {row.product && `${formatZMW(row.product.price)} · `}
              {row.product?.title ?? "Product unavailable"}
            </p>
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "flex-1 truncate",
                  row.unreadCount ? "font-semibold" : "text-muted-foreground",
                )}
              >
                {row.lastMessagePreview || "No messages yet"}
              </span>
              {row.unreadCount > 0 && (
                <Badge>
                  {row.unreadCount}
                  <span className="sr-only"> unread</span>
                </Badge>
              )}
            </div>
          </Link>
        );
      })}
    </nav>
  );
}
