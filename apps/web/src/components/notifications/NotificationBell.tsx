"use client";

import Link from "next/link";
import { Bell } from "lucide-react";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";

export function NotificationBell() {
  const { status } = useAccountAccess();
  const count = useQuery(
    api.notifications.getUnreadCount,
    status === "ready" ? {} : "skip",
  );
  if (status !== "ready") return null;
  return (
    <Button variant="ghost" size="icon" asChild className="relative">
      <Link
        href={ROUTES.NOTIFICATIONS}
        aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
      >
        <Bell className="size-5" />
        {!!count && (
          <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Link>
    </Button>
  );
}
