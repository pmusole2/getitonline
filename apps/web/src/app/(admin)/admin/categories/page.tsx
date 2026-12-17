"use client";

import { useAccountAccess } from "@/hooks/useAccountAccess";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { CategoryManager } from "@/components/admin/categories/CategoryManager";

export default function CategoriesPage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Categories"
        signInMessage="Sign in to manage categories."
      />
    );
  }
  if (access.user.role !== "admin")
    return <p>Only admins can manage categories.</p>;
  return <CategoryManager key={access.user._id} adminId={access.user._id} />;
}
