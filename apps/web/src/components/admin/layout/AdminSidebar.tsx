"use client";

import type { UserRole } from "@/types";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  LayoutDashboard,
  FolderTree,
  ShoppingCart,
  Receipt,
  Wallet,
  Users,
  ClipboardCheck,
  AlertTriangle,
  Store,
  Tags,
  Truck,
} from "lucide-react";
import { ROUTES } from "@/lib/constants";

const sections = [
  {
    title: "Overview",
    items: [
      {
        title: "Dashboard",
        href: ROUTES.ADMIN_DASHBOARD,
        icon: LayoutDashboard,
      },
    ],
  },
  {
    title: "Orders and finance",
    items: [
      { title: "Orders", href: ROUTES.ADMIN_ORDERS, icon: ShoppingCart },
      { title: "Transactions", href: ROUTES.ADMIN_TRANSACTIONS, icon: Receipt },
      { title: "Escrow", href: ROUTES.ADMIN_ESCROW, icon: Wallet },
    ],
  },
  {
    title: "Management",
    items: [
      {
        title: "Users",
        href: ROUTES.ADMIN_USERS,
        icon: Users,
      },
      {
        title: "Stores",
        href: ROUTES.ADMIN_VENDOR_APPLICATIONS,
        icon: Store,
      },
      {
        title: "Listing Review Queue",
        href: ROUTES.ADMIN_LISTING_REVIEW,
        icon: ClipboardCheck,
      },
      {
        title: "Disputes",
        href: ROUTES.ADMIN_DISPUTES,
        icon: AlertTriangle,
      },
      {
        title: "Delivery",
        href: ROUTES.ADMIN_DELIVERY,
        icon: Truck,
      },
      {
        title: "Promotions",
        href: ROUTES.ADMIN_PROMOTIONS,
        icon: Tags,
      },
      { title: "Categories", href: ROUTES.ADMIN_CATEGORIES, icon: FolderTree },
    ],
  },
];

interface AdminSidebarProps {
  role: UserRole;
  className?: string;
}

export function AdminSidebar({ role, className }: AdminSidebarProps) {
  const pathname = usePathname();
  const isAdmin = role === "admin";
  const sidebarNav = sections
    .map((section) => ({
      ...section,
      items: section.items.filter(
        (item) =>
          isAdmin ||
          item.href === ROUTES.ADMIN_DASHBOARD ||
          item.href === ROUTES.ADMIN_DISPUTES ||
          item.href === ROUTES.ADMIN_LISTING_REVIEW
      ),
    }))
    .filter((section) => section.items.length > 0);

  return (
    <div className={cn("flex h-full flex-col border-r bg-background", className)}>
      {/* Header */}
      <div className="flex h-16 items-center justify-between border-b px-4">
        <Link href={ROUTES.ADMIN_DASHBOARD} className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-primary/20 bg-primary shadow-[0_10px_30px_rgba(7,149,249,0.22)]">
            <span className="text-lg font-bold text-primary-foreground">G</span>
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-semibold">Gettitonline</span>
            <span className="text-xs text-muted-foreground">Admin Panel</span>
          </div>
        </Link>
      </div>

      {/* Navigation */}
      <ScrollArea className="flex-1 py-4">
        <div className="space-y-6 px-3">
          {sidebarNav.map((section) => (
            <div key={section.title}>
              <h4 className="mb-2 px-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {section.title}
              </h4>
              <div className="space-y-1">
                {section.items.map((item) => {
                  const isActive = pathname === item.href;
                  return (
                    <Button
                      key={item.href}
                      variant={isActive ? "secondary" : "ghost"}
                      className={cn(
                        "w-full justify-start",
                        isActive && "bg-secondary"
                      )}
                      asChild
                    >
                      <Link href={item.href}>
                        <item.icon className="mr-2 h-4 w-4" />
                        {item.title}
                      </Link>
                    </Button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </ScrollArea>

      {/* Footer */}
      <div className="border-t p-4">
        <Button variant="outline" className="w-full justify-start" asChild>
          <Link href={ROUTES.HOME}>
            <Store className="mr-2 h-4 w-4" />
            Back to Store
          </Link>
        </Button>
      </div>
    </div>
  );
}
