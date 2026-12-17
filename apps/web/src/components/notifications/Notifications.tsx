"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import {
  Bell,
  BellOff,
  CircleAlert,
  CircleCheck,
  ClipboardClock,
  ClipboardList,
  CornerDownLeft,
  CreditCard,
  Landmark,
  MessageSquareText,
  Package,
  Star,
  TicketPercent,
  Truck,
  Warehouse,
  XCircle,
} from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Button } from "@/components/ui/button";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { notificationTarget, type Notification } from "./target";

const limit = 50;
const blue = "bg-blue-500/10 text-blue-600 dark:text-blue-400";
const green = "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
const amber = "bg-amber-500/10 text-amber-700 dark:text-amber-400";
const red = "bg-red-500/10 text-red-600 dark:text-red-400";
const purple = "bg-violet-500/10 text-violet-600 dark:text-violet-400";
const sky = "bg-sky-500/10 text-sky-700 dark:text-sky-400";
const generic = [Bell, "bg-muted text-muted-foreground"] as const;
const icons = {
  order_placed: [Package, blue],
  order_status_update: [Package, blue],
  product_sold: [Package, blue],
  delivery_update: [Truck, purple],
  return_update: [CornerDownLeft, sky],
  listing_approved: [CircleCheck, green],
  listing_rejected: [ClipboardList, amber],
  listing_changes_requested: [ClipboardList, amber],
  product_submitted: [ClipboardClock, blue],
  payment_received: [CreditCard, green],
  funds_released: [CreditCard, green],
  wallet_credit: [CreditCard, green],
  payment_failed: [XCircle, red],
  withdrawal_failed: [XCircle, red],
  withdrawal_initiated: [Landmark, green],
  withdrawal_completed: [Landmark, green],
  wallet_debit: [Landmark, green],
  dispute_update: [CircleAlert, amber],
  new_review: [Star, amber],
  new_message: [MessageSquareText, sky],
  low_stock: [Warehouse, red],
  promo_code: [TicketPercent, purple],
  flash_sale: [TicketPercent, purple],
  cart_reminder: generic,
  price_drop: generic,
  product_recommendation: generic,
  scarcity_alert: generic,
  system: generic,
} satisfies Record<Notification["type"], readonly [typeof Bell, string]>;

export function Notifications() {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user)
    return (
      <AccountAccessNotice
        access={access}
        heading="Notifications"
        signInMessage="Sign in to see your notifications."
        signInHref={`${ROUTES.SIGN_IN}?redirect_url=${encodeURIComponent(ROUTES.NOTIFICATIONS)}`}
      />
    );
  return <NotificationList key={access.user._id} userId={access.user._id} />;
}

function NotificationList({ userId }: { userId: AccountUser["_id"] }) {
  const router = useRouter();
  const rows = useQuery(api.notifications.getUserNotifications, { limit });
  const unread = useQuery(api.notifications.getUnreadCount, {});
  const mark = useMutation(api.notifications.markAsRead);
  const markAll = useMutation(api.notifications.markAllAsRead);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function open(row: Notification) {
    setError("");
    if (!row.isRead) {
      void mark({ notificationId: row._id }).catch(() =>
        setError("Couldn’t mark notification as read. Try again."),
      );
    }
    const href = notificationTarget(row);
    if (href) router.push(href);
  }

  async function readAll() {
    setBusy(true);
    setError("");
    try {
      await markAll({});
    } catch {
      setError("Couldn’t mark all notifications as read. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (
    !rows ||
    rows.some((row) => row.userId !== userId) ||
    unread === undefined
  )
    return (
      <p className="container py-8" role="status">
        Loading notifications…
      </p>
    );

  const groups = new Map<string, Notification[]>();
  for (const row of rows) {
    const day = new Date(row.createdAt).toLocaleDateString(undefined, {
      dateStyle: "full",
    });
    const group = groups.get(day) ?? [];
    group.push(row);
    groups.set(day, group);
  }

  return (
    <div className="container max-w-4xl space-y-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="text-sm text-muted-foreground">
            {unread ? `${unread} unread` : "All caught up"}
            {rows.length === limit && ` · Showing latest ${limit}`}
          </p>
        </div>
        {unread > 0 && (
          <Button variant="outline" disabled={busy} onClick={readAll}>
            {busy ? "Marking…" : "Mark all read"}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!rows.length && (
        <div className="space-y-2 rounded-xl border bg-card px-4 py-16 text-center">
          <BellOff className="mx-auto size-9 text-muted-foreground" />
          <h2 className="font-semibold">No notifications</h2>
          <p className="text-sm text-muted-foreground">
            You’re all caught up! We’ll notify you when something important
            happens.
          </p>
        </div>
      )}
      {Array.from(groups, ([day, items]) => (
        <section key={day}>
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">
            {day}
          </h2>
          <ul className="divide-y rounded-xl border bg-card">
            {items.map((row) => {
              const [Icon, color] = icons[row.type];
              const time = new Date(row.createdAt);
              return (
                <li key={row._id}>
                  <button
                    type="button"
                    onClick={() => open(row)}
                    disabled={row.isRead && !notificationTarget(row)}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg p-4 text-left text-sm enabled:hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                      !row.isRead && "bg-primary/5",
                    )}
                  >
                    <span className={cn("rounded-full p-2", color)}>
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                      <span
                        className={row.isRead ? "font-medium" : "font-bold"}
                      >
                        {row.title}
                      </span>
                      <span className="block text-muted-foreground">
                        {row.message}
                      </span>
                    </span>
                    <time
                      className="text-xs text-muted-foreground"
                      dateTime={time.toISOString()}
                    >
                      {time.toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                    {!row.isRead && (
                      <span className="mt-1 size-2 rounded-full bg-primary">
                        <span className="sr-only">Unread</span>
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
