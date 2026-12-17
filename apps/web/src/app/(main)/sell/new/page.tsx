"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Package } from "lucide-react";
import { ROUTES } from "@/lib/constants";
import { ListingForm } from "@/components/listings/ListingForm";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { toast } from "sonner";
import { canManageCatalog, canManageListings } from "@/lib/roles";

export default function CreateListingPage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || access.user === null) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Create a Listing"
        signInMessage="Please sign in to create a listing"
      />
    );
  }
  return <CreateListingContent key={access.user._id} user={access.user} />;
}

function CreateListingContent({ user }: { user: AccountUser }) {
  const router = useRouter();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const vendorProfile = useQuery(
    api.vendors.getMyVendorProfile,
    user?._id && !user.isBanned ? {} : "skip",
  );
  const storefront = useQuery(
    api.platform.getStorefront,
    canManageCatalog(user.role) ? {} : "skip",
  );
  const hasListingAccess = canManageListings(user?.role, vendorProfile?.status ?? null);
  const createProduct = useMutation(api.products.createProduct);
  // Listing access depends on the vendor profile, so wait for it before deciding.
  if (vendorProfile === undefined || (canManageCatalog(user.role) && storefront === undefined)) {
    return (
      <div className="container space-y-6 py-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  if (!hasListingAccess) {
    return (
      <div className="container flex flex-col items-center justify-center py-16">
        <Package className="h-16 w-16 text-muted-foreground" />
        <h1 className="mt-4 text-2xl font-bold">Listing Access Restricted</h1>
        <p className="mt-2 text-center text-muted-foreground">
          Apply as a vendor from the sell dashboard before creating listings.
        </p>
        <Button asChild className="mt-6">
          <Link href={ROUTES.SELL}>Open Sell Dashboard</Link>
        </Button>
      </div>
    );
  }

  if (canManageCatalog(user.role) && !storefront?.isConfigured) {
    return (
      <p className="container py-6">
        Configure the company storefront before creating official listings.
      </p>
    );
  }

  return (
    <ListingForm
      heading="Create a New Listing"
      onSave={async (payload) => {
        const productId = await createProduct(payload);
        if (!mounted.current) return;
        toast.success(
          payload.status === "draft" ? "Listing saved as draft" : "Listing submitted for review",
        );
        router.push(ROUTES.PRODUCT(productId));
      }}
    />
  );
}
