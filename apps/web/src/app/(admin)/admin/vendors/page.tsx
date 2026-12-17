"use client";
import { StoreManagement } from "@/components/admin/StoreManagement";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
export default function AdminVendorsPage() {
  const access = useAccountAccess();
  const user = access.user;

  if (access.status !== "ready" || !user) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Staff workspace"
        signInMessage="Please sign in to use this area."
      />
    );
  }

  if (user?.role !== "admin") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Access Restricted</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Only Super Admins can manage stores.
        </CardContent>
      </Card>
    );
  }

  return <StoreManagement key={user._id} adminId={user._id} />;
}
