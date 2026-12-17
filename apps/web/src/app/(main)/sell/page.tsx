"use client";

import { ChangeEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Building2,
  ClipboardCheck,
  Loader2,
  Package,
  ShieldCheck,
  ShoppingBag,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { formatZMW } from "@gettitonline/shared";
import { ROUTES } from "@/lib/constants";
import {
  storageUploadMessage,
  useStorageUpload,
} from "@/hooks/useStorageUpload";
import {
  canManageCatalog,
  canManageListings,
  isReviewerRole,
} from "@/lib/roles";

type VendorStatus =
  | "pending"
  | "approved"
  | "changes_requested"
  | "suspended";

type ProductStatus =
  | "draft"
  | "pending_review"
  | "changes_requested"
  | "rejected"
  | "active"
  | "sold"
  | "suspended";

const vendorStatusCopy: Record<
  VendorStatus,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  pending: { label: "Pending Review", variant: "outline" },
  approved: { label: "Approved", variant: "default" },
  changes_requested: { label: "Changes Requested", variant: "secondary" },
  suspended: { label: "Suspended", variant: "destructive" },
};

const productStatusCopy: Record<
  ProductStatus,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  draft: { label: "Draft", variant: "outline" },
  pending_review: { label: "Pending Review", variant: "secondary" },
  changes_requested: { label: "Changes Requested", variant: "secondary" },
  rejected: { label: "Rejected", variant: "destructive" },
  active: { label: "Active", variant: "default" },
  sold: { label: "Sold", variant: "secondary" },
  suspended: { label: "Suspended", variant: "destructive" },
};

type VendorApplicationForm = {
  storeName: string;
  description: string;
  logoUrl: string;
  bannerUrl: string;
  contactEmail: string;
  contactPhone: string;
  street: string;
  city: string;
  province: string;
  country: string;
  website: string;
  instagram: string;
  facebook: string;
};

const emptyVendorForm: VendorApplicationForm = {
  storeName: "",
  description: "",
  logoUrl: "",
  bannerUrl: "",
  contactEmail: "",
  contactPhone: "",
  street: "",
  city: "",
  province: "",
  country: "Zambia",
  website: "",
  instagram: "",
  facebook: "",
};

function normalizeOptionalUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return trimmed;
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

function ListingTable({
  products,
  filtered,
}: {
  filtered: boolean;
  products: Array<{
    _id: string;
    title: string;
    price: number;
    quantity: number;
    status: ProductStatus;
    updatedAt: number;
  }>;
}) {
  if (products.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
        {filtered ? "No listings match this status." : "No listings yet."}
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Listing</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Price</TableHead>
          <TableHead>Stock</TableHead>
          <TableHead>Updated</TableHead>
          <TableHead className="text-right">Open</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {products.map((product) => (
          <TableRow key={product._id} id={`listing-${product._id}`} className="scroll-mt-20 target:bg-accent">
            <TableCell className="font-medium">{product.title}</TableCell>
            <TableCell>
              <Badge variant={productStatusCopy[product.status].variant}>
                {productStatusCopy[product.status].label}
              </Badge>
            </TableCell>
            <TableCell>{formatZMW(product.price)}</TableCell>
            <TableCell>{product.quantity}</TableCell>
            <TableCell>
              {formatDistanceToNow(new Date(product.updatedAt), {
                addSuffix: true,
              })}
            </TableCell>
            <TableCell className="text-right">
              <Button variant="outline" size="sm" asChild>
                <Link href={ROUTES.EDIT_LISTING(product._id)}>Edit</Link>
              </Button>
              <Button variant="ghost" size="sm" asChild>
                <Link href={ROUTES.PRODUCT(product._id)}>View</Link>
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function SellDashboardPage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || access.user === null) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Sell on Gettitonline"
        signInMessage="Sign in to apply as a vendor or manage your listings."
      />
    );
  }
  return <SellDashboardContent key={`${access.user.clerkId}:${access.user._id}:${access.user.role}`} user={access.user} />;
}

function SellDashboardContent({ user }: { user: AccountUser }) {
  const profile = useQuery(
    api.vendors.getMyVendorProfile,
    user?._id && !user.isBanned ? {} : "skip"
  );
  const vendorProfile = profile && profile.ownerUserId !== user._id ? undefined : profile;
  const submitApplication = useMutation(api.vendors.submitApplication);
  const uploadFile = useStorageUpload();

  const isCompanyCatalogManager = canManageCatalog(user?.role);
  const isReviewerOnly = isReviewerRole(user?.role) && !isCompanyCatalogManager;
  const hasListingAccess = canManageListings(
    user?.role,
    vendorProfile?.status ?? null
  );

  const storefront = useQuery(api.platform.getStorefront, isCompanyCatalogManager ? {} : "skip");
  const sellerId = isCompanyCatalogManager ? storefront?.companySellerUserId : hasListingAccess && !isReviewerOnly ? user._id : null;
  const escrow = useQuery(api.escrow.getSellerPendingEscrow, sellerId ? { sellerId } : "skip");
  const [filter, setFilter] = useState("all");

  const companyProducts = useQuery(
    api.products.getManagedCatalogProducts,
    user?._id && isCompanyCatalogManager ? {} : "skip"
  );
  const companyOrders = useQuery(
    api.orders.getManagedCatalogOrders,
    user?._id && isCompanyCatalogManager ? {} : "skip"
  );
  const vendorProducts = useQuery(
    api.products.getMyListings,
    sellerId && !isCompanyCatalogManager
      ? {}
      : "skip"
  );
  const vendorOrders = useQuery(
    api.orders.getSellerOrders,
    sellerId && !isCompanyCatalogManager
      ? { sellerId: user._id }
      : "skip"
  );

  const [form, setForm] = useState<VendorApplicationForm>(emptyVendorForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadingField, setUploadingField] = useState<
    "logoUrl" | "bannerUrl" | null
  >(null);

  useEffect(() => {
    if (!vendorProfile) {
      return;
    }

    setForm({
      storeName: vendorProfile.storeName,
      description: vendorProfile.description,
      logoUrl: vendorProfile.logoUrl ?? "",
      bannerUrl: vendorProfile.bannerUrl ?? "",
      contactEmail: vendorProfile.contactEmail,
      contactPhone: vendorProfile.contactPhone ?? "",
      street: vendorProfile.address.street,
      city: vendorProfile.address.city,
      province: vendorProfile.address.province,
      country: vendorProfile.address.country,
      website: vendorProfile.socialLinks?.website ?? "",
      instagram: vendorProfile.socialLinks?.instagram ?? "",
      facebook: vendorProfile.socialLinks?.facebook ?? "",
    });
  }, [vendorProfile]);

  const listings = useMemo(
    () => (isCompanyCatalogManager ? companyProducts ?? [] : vendorProducts ?? []),
    [companyProducts, isCompanyCatalogManager, vendorProducts]
  );
  const orders = useMemo(
    () => (isCompanyCatalogManager ? companyOrders ?? [] : vendorOrders ?? []),
    [companyOrders, isCompanyCatalogManager, vendorOrders]
  );

  const stats = useMemo(
    () => ({
      inventory: listings.reduce((sum, item) => sum + item.price * item.quantity, 0),
      fulfilment: orders.filter(o => ["paid", "processing", "shipped"].includes(o.status)).length,
      pipeline: orders.reduce((sum, o) => ["paid", "processing", "shipped", "delivered", "completed"].includes(o.status) ? sum + o.sellerPayout : sum, 0),
      active: listings.filter((product) => product.status === "active").length,
      pending: listings.filter((product) => product.status === "pending_review")
        .length,
      actionRequired: listings.filter(
        (product) => product.status === "changes_requested"
      ).length,
      orders: orders.length,
    }),
    [listings, orders]
  );

  const uploadBrandAsset = async (
    event: ChangeEvent<HTMLInputElement>,
    field: "logoUrl" | "bannerUrl"
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    try {
      setUploadingField(field);
      // The URL is used only once the file is registered to the signed-in owner.
      const outcome = await uploadFile(file);
      if (outcome.status !== "uploaded") {
        toast.error(storageUploadMessage(outcome));
        return;
      }

      setForm((current) => ({
        ...current,
        [field]: outcome.url,
      }));
      toast.success(field === "logoUrl" ? "Logo uploaded" : "Banner uploaded");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to upload asset";
      toast.error(message);
    } finally {
      setUploadingField(null);
    }
  };

  const handleApplicationSubmit = async () => {
    if (!user) {
      return;
    }

    if (
      !form.storeName.trim() ||
      !form.description.trim() ||
      !form.contactEmail.trim() ||
      !form.street.trim() ||
      !form.city.trim() ||
      !form.province.trim() ||
      !form.country.trim()
    ) {
      toast.error("Complete the required store details first.");
      return;
    }

    setIsSubmitting(true);

    try {
      await submitApplication({
        storeName: form.storeName.trim(),
        description: form.description.trim(),
        logoUrl: normalizeOptionalUrl(form.logoUrl),
        bannerUrl: normalizeOptionalUrl(form.bannerUrl),
        contactEmail: form.contactEmail.trim(),
        contactPhone: form.contactPhone.trim() || undefined,
        address: {
          street: form.street.trim(),
          city: form.city.trim(),
          province: form.province.trim(),
          country: form.country.trim(),
        },
        socialLinks: {
          website: normalizeOptionalUrl(form.website),
          instagram: normalizeOptionalUrl(form.instagram),
          facebook: normalizeOptionalUrl(form.facebook),
        },
      });

      toast.success(
        vendorProfile
          ? "Vendor application resubmitted."
          : "Vendor application submitted."
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to submit application";
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (
    vendorProfile === undefined ||
    (isCompanyCatalogManager &&
      (companyProducts === undefined || companyOrders === undefined)) ||
    (!isReviewerOnly && vendorProfile?.status === "approved" &&
      !isCompanyCatalogManager &&
      (vendorProducts === undefined || vendorOrders === undefined))
  ) {
    return (
      <div className="container space-y-6 py-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid gap-4 md:grid-cols-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (isReviewerOnly) {
    return (
      <div className="container py-6">
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href={ROUTES.HOME}>Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Seller Operations</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <Card>
          <CardHeader>
            <CardTitle>Review Operations</CardTitle>
            <CardDescription>
              Review submitted listings before they go live.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row">
            <Button asChild>
              <Link href={ROUTES.ADMIN_LISTING_REVIEW}>Review Listings</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (hasListingAccess) {
    const title = isCompanyCatalogManager
      ? storefront?.companyDisplayName ?? "Company Catalog"
      : vendorProfile?.storeName || "My Store";
    const subtitle = isCompanyCatalogManager
      ? storefront?.isConfigured ? "Official storefront" : storefront ? "Storefront not configured" : "Loading storefront…"
      : "Approved vendor";

    return (
      <div className="container py-6">
        <Breadcrumb className="mb-6">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href={ROUTES.HOME}>Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>

        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="text-muted-foreground">{subtitle}</p>
          </div>
          <Button asChild><Link href={ROUTES.CREATE_LISTING}>Create listing</Link></Button>
        </div>

        <nav aria-label="Seller tools" className="mb-6 flex flex-wrap gap-2">
          {[
            ["Import CSV", ROUTES.IMPORT_LISTINGS],
            ["Orders", ROUTES.SELLER_ORDERS], ["Returns", ROUTES.SELLER_RETURNS],
            ["Reviews", ROUTES.SELLER_REVIEWS], ["Payouts", ROUTES.WALLET], ["Messages", ROUTES.MESSAGES], ["Disputes", ROUTES.DISPUTES],
            ...(user.role === "admin" ? [
              ["Review listings", ROUTES.ADMIN_LISTING_REVIEW], ["Dashboard", ROUTES.ADMIN_DASHBOARD],
              ["Users", ROUTES.ADMIN_USERS], ["Stores", ROUTES.ADMIN_VENDOR_APPLICATIONS], ["Categories", ROUTES.ADMIN_CATEGORIES],
              ["Delivery", ROUTES.ADMIN_DELIVERY], ["Promotions", ROUTES.ADMIN_PROMOTIONS],
              ["Admin orders", ROUTES.ADMIN_ORDERS], ["Transactions", ROUTES.ADMIN_TRANSACTIONS], ["Escrow", ROUTES.ADMIN_ESCROW],
            ] : []),
          ].map(([label, href]) => (
            <Button key={href} asChild variant="outline"><Link href={href}>{label}</Link></Button>
          ))}
        </nav>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            ["Active listings", stats.active], ["Needs review", stats.pending + stats.actionRequired],
            ["Fulfilment", stats.fulfilment],
            ["Pending payout", escrow ? formatZMW(escrow.totalPending) : sellerId === null ? "Unavailable" : "Loading…"],
            ["Inventory value", formatZMW(stats.inventory)], ["Orders", stats.orders],
            ["Payout pipeline", formatZMW(stats.pipeline)], ["Action Needed", stats.actionRequired],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl border bg-card p-3 sm:p-4">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="break-words text-xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="my-5 flex flex-wrap gap-4 text-sm">
          {["paid", "processing", "shipped", "completed"].map(status => (
            <span key={status} className="capitalize">{status} · {orders.filter(o => o.status === status).length}</span>
          ))}
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Listings</CardTitle>
            <CardDescription>
              Drafts stay private. Submitted listings stay hidden until staff
              approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">
              Listing status
              <select className="rounded-md border bg-background p-2" value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="all">All ({listings.length})</option>
                {Object.entries(productStatusCopy).map(([status, copy]) => (
                  <option key={status} value={status}>{copy.label} ({listings.filter(p => p.status === status).length})</option>
                ))}
              </select>
            </label>
            <ListingTable filtered={filter !== "all"} products={listings.filter(p => filter === "all" || p.status === filter)} />
          </CardContent>
        </Card>
      </div>
    );
  }

  const vendorStatus = vendorProfile?.status as VendorStatus | undefined;

  return (
    <div className="container py-6">
      <Breadcrumb className="mb-6">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href={ROUTES.HOME}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Vendor Application</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {vendorStatus === "suspended" && (
        <Button asChild className="mb-4"><Link href={ROUTES.SELLER_ORDERS}>View existing orders</Link></Button>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Apply to Become a Vendor</CardTitle>
            <CardDescription>
              Set up your store details, branding, and contact information for
              admin review.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="storeName">Store Name</Label>
                <Input
                  id="storeName"
                  value={form.storeName}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      storeName: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="description">Store Description</Label>
                <Textarea
                  id="description"
                  rows={5}
                  value={form.description}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contactEmail">Contact Email</Label>
                <Input
                  id="contactEmail"
                  type="email"
                  value={form.contactEmail}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      contactEmail: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="contactPhone">Contact Phone</Label>
                <Input
                  id="contactPhone"
                  value={form.contactPhone}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      contactPhone: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="street">Street</Label>
                <Input
                  id="street"
                  value={form.street}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      street: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="city">City</Label>
                <Input
                  id="city"
                  value={form.city}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      city: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="province">Province</Label>
                <Input
                  id="province"
                  value={form.province}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      province: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="country">Country</Label>
                <Input
                  id="country"
                  value={form.country}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      country: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="website">Website</Label>
                <Input
                  id="website"
                  value={form.website}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      website: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="instagram">Instagram</Label>
                <Input
                  id="instagram"
                  value={form.instagram}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      instagram: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="facebook">Facebook</Label>
                <Input
                  id="facebook"
                  value={form.facebook}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      facebook: event.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label>Store Logo</Label>
                <Input
                  type="file"
                  accept="image/*"
                  onChange={(event) => void uploadBrandAsset(event, "logoUrl")}
                />
                {uploadingField === "logoUrl" && (
                  <p className="text-sm text-muted-foreground">Uploading logo…</p>
                )}
                {form.logoUrl && (
                  <img
                    src={form.logoUrl}
                    alt="Store logo preview"
                    className="h-20 w-20 rounded-lg border object-cover"
                  />
                )}
              </div>
              <div className="space-y-2">
                <Label>Store Banner</Label>
                <Input
                  id="bannerUrl"
                  placeholder="https://example.com/banner.jpg"
                  value={form.bannerUrl}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      bannerUrl: event.target.value,
                    }))
                  }
                />
                <Input
                  type="file"
                  accept="image/*"
                  onChange={(event) => void uploadBrandAsset(event, "bannerUrl")}
                />
                {uploadingField === "bannerUrl" && (
                  <p className="text-sm text-muted-foreground">Uploading banner…</p>
                )}
                {form.bannerUrl && (
                  <img
                    src={normalizeOptionalUrl(form.bannerUrl) ?? form.bannerUrl}
                    alt="Store banner preview"
                    className="h-24 w-full rounded-lg border object-cover"
                  />
                )}
              </div>
            </div>

            <Button onClick={handleApplicationSubmit} disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {vendorProfile ? "Resubmit Vendor Application" : "Submit Vendor Application"}
            </Button>
          </CardContent>
        </Card>

        <div className="order-first space-y-6 lg:order-last">
          <Card>
            <CardHeader>
              <CardTitle>Application Status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {vendorStatus ? (
                <>
                  <Badge variant={vendorStatusCopy[vendorStatus].variant}>
                    {vendorStatusCopy[vendorStatus].label}
                  </Badge>
                  {vendorProfile?.reviewNotes && (
                    <p className="text-sm text-muted-foreground">
                      {vendorProfile.reviewNotes}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  You have not submitted a vendor application yet.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>What Happens Next</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-muted-foreground">
              <div className="flex items-start gap-3">
                <Building2 className="mt-0.5 h-4 w-4 text-primary" />
                <p>Super Admins review your store identity, branding, and contact details.</p>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 text-primary" />
                <p>Approved vendors can create listings, but every listing still needs staff approval before going live.</p>
              </div>
              <div className="flex items-start gap-3">
                <ClipboardCheck className="mt-0.5 h-4 w-4 text-primary" />
                <p>If changes are requested, update your details here and resubmit.</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
