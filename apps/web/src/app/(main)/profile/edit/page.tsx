"use client";

import { useClerk } from "@clerk/nextjs";
import { useMutation } from "convex/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { api } from "../../../../../../../convex/_generated/api";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";

export default function EditProfilePage() {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Edit Profile"
        signInMessage="Sign in to edit your profile."
      />
    );
  }
  return <EditProfile key={access.user.clerkId} user={access.user} />;
}

function EditProfile({ user }: { user: AccountUser }) {
  const clerk = useClerk();
  const router = useRouter();
  const live = useRef(false);
  useLayoutEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const update = useMutation(api.users.updateProfile);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const identity = clerk.user;
    if (!live.current || saving || identity?.id !== user.clerkId) return;
    const data = new FormData(event.currentTarget);
    const field = (key: string) => String(data.get(key) ?? "").trim();
    const firstName = field("firstName"),
      lastName = field("lastName");
    if (!firstName || !lastName) return setError("First name and last name are required");
    setSaving(true);
    setError("");
    try {
      // Both the Clerk webhook and useAuth copy these names back into Convex.
      if (identity.firstName !== firstName || identity.lastName !== lastName) {
        await identity.update({ firstName, lastName });
      }
      if (!live.current || clerk.user?.id !== user.clerkId) return;
      await update({ firstName, lastName, phone: field("phone") });
      if (!live.current || clerk.user?.id !== user.clerkId) return;
      toast.success("Profile updated successfully");
      router.push(ROUTES.PROFILE);
    } catch {
      setError("Could not save all changes. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="container mx-auto max-w-3xl space-y-6 py-8">
      <Link className="text-sm underline" href={ROUTES.PROFILE}>
        Profile
      </Link>
      <h1 className="text-3xl font-bold">Edit Profile</h1>
      <Card className="p-6">
        <form onSubmit={submit} className="space-y-6">
          <fieldset disabled={saving} className="grid gap-5 sm:grid-cols-2">
            <label>
              First Name *
              <Input required name="firstName" autoComplete="given-name" defaultValue={user.firstName} />
            </label>
            <label>
              Last Name *
              <Input required name="lastName" autoComplete="family-name" defaultValue={user.lastName} />
            </label>
            <label>
              Phone Number
              <Input type="tel" name="phone" autoComplete="tel" defaultValue={user.phone} />
            </label>
            <label>
              Email Address
              <Input readOnly value={user.email} />
            </label>
          </fieldset>
          <p className="text-muted-foreground">
            {user.isVerified ? "Verified Account" : "Account Not Verified"}
          </p>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button disabled={saving}>{saving ? "Saving…" : "Save Changes"}</Button>
        </form>
      </Card>
    </section>
  );
}
