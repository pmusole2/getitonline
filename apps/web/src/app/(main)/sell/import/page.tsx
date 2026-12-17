"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../../../../../convex/_generated/api";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { CsvImport } from "@/components/listings/CsvImport";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { canManageCatalog, canManageListings } from "@/lib/roles";
import { ROUTES } from "@/lib/constants";

export default function ImportPage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user) {
    return <AccountAccessNotice access={access} heading="Import listings" signInMessage="Please sign in to create a listing" />;
  }
  return <Access key={access.user._id} user={access.user} />;
}

function Access({ user }: { user: AccountUser }) {
  const staff = canManageCatalog(user.role);
  const vendor = useQuery(api.vendors.getMyVendorProfile, staff ? "skip" : {});
  const storefront = useQuery(api.platform.getStorefront, staff ? {} : "skip");
  if (staff ? storefront === undefined : vendor === undefined) return <p>Checking listing access…</p>;
  if (user.isBanned || user.role === "moderator" || !canManageListings(user.role, vendor?.status)) {
    return (
      <div className="container space-y-3 py-16 text-center">
        <h1 className="text-2xl font-bold">Listing Access Restricted</h1>
        <p>Apply as a vendor from the sell dashboard before creating listings.</p>
        <Link className="underline" href={ROUTES.SELL}>
          Open Sell Dashboard
        </Link>
      </div>
    );
  }
  if (staff && !storefront?.isConfigured) {
    return <p className="container py-6">Configure the company storefront before creating official listings.</p>;
  }
  return <CsvImport />;
}
