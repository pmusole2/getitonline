"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import type { AiSubject } from "@gettitonline/shared";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import {
  browserStore,
  disclosures,
  isAiConsentAllowed,
  revokeAiConsent,
  watchConsent,
} from "@/hooks/aiConsentGate";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";
import {
  HELP_CENTER_URL,
  SUPPORT_EMAIL_URL,
  PRIVACY_POLICY_URL,
  TERMS_OF_SERVICE_URL,
  ROUTES,
} from "@/lib/constants";
import { getRoleLabel } from "@/lib/roles";
import { useAccountTheme } from "@/providers/ThemeProvider";
import { DeleteAccount } from "./DeleteAccount";

function Sharing({ subject }: { subject: AiSubject }) {
  const { runWithConsent, consentDialog } = useAiConsentGate(subject);
  const [status, setStatus] = useState<"Off" | "On" | "Selected features" | null>(null);
  useEffect(() => {
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      const [general, image, listing] = await Promise.all(
        disclosures.map((feature) => isAiConsentAllowed(browserStore, subject, feature)),
      );
      if (generation === current) setStatus(general ? "On" : image || listing ? "Selected features" : "Off");
    }
    const stop = watchConsent(refresh);
    void refresh();
    return () => {
      generation++;
      stop();
    };
  }, [subject]);
  return (
    <Card className="p-6">
      <CardTitle>AI Features</CardTitle>
      <p role="status">AI data sharing on this browser · {status ?? "Loading…"}</p>
      <div className="flex flex-wrap gap-2">
        {status && status !== "On" && (
          <Button
            onClick={() =>
              runWithConsent(
                "dispute",
                async () => {},
                () => {},
              )
            }
          >
            Allow
          </Button>
        )}
        {status && status !== "Off" && (
          <Button variant="outline" onClick={() => revokeAiConsent(browserStore, subject)}>
            Turn Off
          </Button>
        )}
      </div>
      {consentDialog}
    </Card>
  );
}

export default function SettingsPage() {
  const access = useAccountAccess();
  const { theme, setMode, saving } = useAccountTheme();
  const user = access.user;
  if (access.status !== "ready" || !user) {
    return (
      <AccountAccessNotice
        access={access}
        heading="Settings"
        signInMessage="Sign in to manage your settings."
      />
    );
  }
  return (
    <section className="container mx-auto max-w-5xl space-y-6 py-8" key={user.clerkId}>
      <h1 className="text-3xl font-bold">Settings</h1>
      <div className="grid items-start gap-6 md:grid-cols-2">
        <div className="grid min-w-0 gap-6">
          <Card className="p-6">
            <CardTitle>Account</CardTitle>
            <dl className="grid grid-cols-[auto_1fr] gap-3">
              <dt>Email</dt>
              <dd className="break-all">{user.email}</dd>
              <dt>Role</dt>
              <dd>{getRoleLabel(user.role)}</dd>
              <dt>Member Since</dt>
              <dd>{format(user.createdAt, "MMMM yyyy")}</dd>
            </dl>
            <Link className="underline" href={ROUTES.EDIT_PROFILE}>
              Edit Profile
            </Link>
          </Card>
          <Card className="p-6">
            <CardTitle>Help &amp; Support</CardTitle>
            <nav aria-label="Support and legal" className="grid gap-3 underline">
              <a href={HELP_CENTER_URL}>Help Center</a>
              <a href={SUPPORT_EMAIL_URL}>Contact Support</a>
              <a href={PRIVACY_POLICY_URL}>Privacy Policy</a>
              <a href={TERMS_OF_SERVICE_URL}>Terms of Service</a>
            </nav>
          </Card>
        </div>
        <div className="grid min-w-0 gap-6">
          <Card className="p-6">
            <CardTitle>Theme</CardTitle>
            <div className="flex flex-wrap gap-2">
              {(["light", "dark", "system"] as const).map((mode) => (
                <Button
                  key={mode}
                  className="capitalize"
                  variant={theme === mode ? "default" : "outline"}
                  aria-pressed={theme === mode}
                  disabled={saving}
                  onClick={() => setMode(mode)}
                >
                  {mode}
                </Button>
              ))}
            </div>
          </Card>
          <Sharing subject={`account:${user.clerkId}`} />
          <Card className="items-start p-6">
            <p>Permanently delete your account and sign out</p>
            <DeleteAccount id={user.clerkId} />
          </Card>
        </div>
      </div>
    </section>
  );
}
