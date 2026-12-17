"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { PackingSlip } from "@/components/orders/PackingSlip";
import { SellerOrderActions, useSellerFulfilment } from "@/components/orders/SellerOrderActions";
import {
  Package,
  Clock,
  Truck,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ShoppingBag,
  ChevronRight,
} from "lucide-react";
import { ROUTES } from "@/lib/constants";
import { formatZMW } from "@gettitonline/shared";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { formatDistanceToNow } from "date-fns";
import { canManageCatalog } from "@/lib/roles";

type OrderStatus =
  | "pending_payment"
  | "paid"
  | "processing"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "disputed";

const STATUS_CONFIG: Record<
  OrderStatus,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: React.ElementType }
> = {
  pending_payment: { label: "Pending Payment", variant: "outline", icon: Clock },
  paid: { label: "Paid", variant: "secondary", icon: CheckCircle },
  processing: { label: "Processing", variant: "secondary", icon: Package },
  shipped: { label: "Shipped", variant: "default", icon: Truck },
  delivered: { label: "Delivered", variant: "default", icon: CheckCircle },
  completed: { label: "Completed", variant: "default", icon: CheckCircle },
  cancelled: { label: "Cancelled", variant: "destructive", icon: XCircle },
  disputed: { label: "Disputed", variant: "destructive", icon: AlertTriangle },
};

export default function SellerOrdersPage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || access.user === null) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Seller Orders"
        signInMessage="Please sign in to view your orders"
      />
    );
  }
  return <SellerOrdersContent key={`${access.user.clerkId}:${access.user._id}:${access.user.role}`} user={access.user} />;
}

function SellerOrdersContent({ user }: { user: AccountUser }) {
  const hasCatalogAccess = canManageCatalog(user?.role);
  const [activeTab, setActiveTab] = useState<"pending" | "shipped" | "completed" | "all">("pending");
  const vendor = useQuery(api.vendors.getMyVendorProfile, hasCatalogAccess ? "skip" : {});
  const canReadOrders = vendor?.ownerUserId === user._id && (vendor.status === "approved" || vendor.status === "suspended");
  const own = useQuery(
    api.orders.getSellerOrders,
    canReadOrders && !hasCatalogAccess ? { sellerId: user._id } : "skip"
  );
  const managed = useQuery(
    api.orders.getManagedCatalogOrders,
    hasCatalogAccess ? {} : "skip"
  );
  const orders = hasCatalogAccess ? managed : own;
  const fulfilment = useSellerFulfilment(user._id);

  if (!hasCatalogAccess && vendor !== undefined && !canReadOrders) {
    return (
      <div className="container flex flex-col items-center justify-center py-16">
        <Package className="h-16 w-16 text-muted-foreground" />
        <h1 className="mt-4 text-2xl font-bold">Approved seller access required</h1>
        <p className="mt-2 text-center text-muted-foreground">
          Apply to sell or check your application status.
        </p>
        <Button asChild className="mt-4"><Link href={ROUTES.SELL}>Vendor application</Link></Button>
      </div>
    );
  }

  if (orders === undefined) return <SellerOrdersSkeleton />;

  // Filter orders based on tab
  const filteredOrders = orders?.filter((order) => {
    if (activeTab === "all") return true;
    if (activeTab === "pending") {
      return ["paid", "processing"].includes(order.status);
    }
    if (activeTab === "shipped") {
      return ["shipped", "delivered"].includes(order.status);
    }
    if (activeTab === "completed") {
      return ["completed", "cancelled"].includes(order.status);
    }
    return true;
  });

  // Calculate counts
  const pendingCount = orders?.filter((o) => ["paid", "processing"].includes(o.status)).length || 0;
  const shippedCount = orders?.filter((o) => ["shipped", "delivered"].includes(o.status)).length || 0;
  const completedCount = orders?.filter((o) => ["completed", "cancelled"].includes(o.status)).length || 0;

  // Empty state
  if (!orders || orders.length === 0) {
    return (
      <div className="container flex flex-col items-center justify-center py-16">
        <ShoppingBag className="h-16 w-16 text-muted-foreground" />
        <h1 className="mt-4 text-2xl font-bold">No sales yet</h1>
        <p className="mt-2 text-muted-foreground">
          When you make sales, they will appear here
        </p>
        <Button asChild className="mt-6">
          <Link href={ROUTES.SELL}>Manage Listings</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="container py-6">
      {/* Breadcrumb */}
      <Breadcrumb className="mb-6">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href={ROUTES.HOME}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink href={ROUTES.SELL}>Selling</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Orders</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className="mb-6 text-2xl font-bold">{hasCatalogAccess ? "Catalog Orders" : "Seller Orders"}</h1>

      {/* Pending Orders Alert */}
      {pendingCount > 0 && (
        <Card className="mb-6 border-amber-200 bg-amber-50 dark:bg-amber-950/20">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <div>
              <p className="font-medium">
                You have {pendingCount} order{pendingCount > 1 ? "s" : ""} waiting to be processed
              </p>
              <p className="text-sm text-muted-foreground">
                Process orders quickly to maintain good ratings
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <TabsList className="mb-6 grid h-auto w-full grid-cols-2 sm:inline-flex sm:w-auto">
          <TabsTrigger value="pending">
            Pending ({pendingCount})
          </TabsTrigger>
          <TabsTrigger value="shipped">
            Shipped ({shippedCount})
          </TabsTrigger>
          <TabsTrigger value="completed">
            Completed ({completedCount})
          </TabsTrigger>
          <TabsTrigger value="all">
            All ({orders.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value={activeTab} className="space-y-4">
          {filteredOrders?.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Package className="h-12 w-12 text-muted-foreground" />
                <p className="mt-4 text-muted-foreground">
                  No orders in this category
                </p>
              </CardContent>
            </Card>
          ) : (
            filteredOrders?.map((order) => {
              const statusConfig = STATUS_CONFIG[order.status as OrderStatus];
              const StatusIcon = statusConfig?.icon || Package;
              return (
                <Card key={order._id} className="overflow-hidden">
                  <CardContent className="p-0">
                    {/* Order Header */}
                    <div className="flex flex-wrap items-center justify-between gap-4 border-b bg-muted/30 p-4">
                      <div className="flex flex-wrap items-center gap-4">
                        <div>
                          <p className="text-sm text-muted-foreground">
                            Order #{order.orderNumber}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {formatDistanceToNow(order.createdAt, { addSuffix: true })}
                          </p>
                        </div>
                        <Badge variant={statusConfig?.variant}>
                          <StatusIcon className="mr-1 h-3 w-3" />
                          {statusConfig?.label}
                        </Badge>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold">{formatZMW(order.sellerPayout)}</p>
                        <p className="text-xs text-muted-foreground">
                          Buyer: {order.buyer?.firstName} {order.buyer?.lastName}
                        </p>
                      </div>
                    </div>

                    {/* Order Items */}
                    <div className="p-4">
                      <div className="flex flex-col gap-4 sm:flex-row">
                        {/* Product Images */}
                        <div className="flex -space-x-2">
                          {order.items.slice(0, 3).map((item, index) => (
                            <div
                              key={index}
                              className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 border-background bg-muted"
                            >
                              <img
                                src={item.image || "/placeholder.png"}
                                alt={item.title}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ))}
                          {order.items.length > 3 && (
                            <div className="flex h-16 w-16 items-center justify-center rounded-lg border-2 border-background bg-muted text-sm font-medium">
                              +{order.items.length - 3}
                            </div>
                          )}
                        </div>

                        {/* Order Details */}
                        <div className="flex-1 min-w-0">
                          <p className="font-medium line-clamp-1">
                            {order.items[0].title}
                            {order.items.length > 1 && ` and ${order.items.length - 1} more`}
                          </p>
                          <p className="text-sm text-muted-foreground mt-1">
                            {order.items.reduce((sum, item) => sum + item.quantity, 0)} items
                          </p>

                          {/* Shipping Address */}
                          <p className="text-sm text-muted-foreground mt-2">
                            Ship to: {order.shippingAddress.city}, {order.shippingAddress.province}
                          </p>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-col gap-2">
                          <SellerOrderActions order={order} fulfilment={fulfilment} />
                          {order.buyerId !== user._id && <PackingSlip order={order} />}
                          <Button variant="ghost" size="sm" asChild>
                            <Link href={ROUTES.ORDER(order._id)}>
                              Details
                              <ChevronRight className="ml-1 h-4 w-4" />
                            </Link>
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>
      </Tabs>

    </div>
  );
}

function SellerOrdersSkeleton() {
  return (
    <div className="container py-6">
      <Skeleton className="mb-6 h-4 w-48" />
      <Skeleton className="mb-6 h-8 w-40" />
      <Skeleton className="mb-6 h-10 w-full max-w-96" />
      <div className="space-y-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-0">
              <Skeleton className="h-16 w-full" />
              <div className="p-4">
                <div className="flex flex-col gap-4 sm:flex-row">
                  <Skeleton className="h-16 w-16 rounded-lg" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-5 w-3/4" />
                    <Skeleton className="h-4 w-1/4" />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
