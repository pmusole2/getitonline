"use client";

import { useClerk, useReverification } from "@clerk/nextjs";
import { isReverificationCancelledError } from "@clerk/nextjs/errors";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogCancel,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { browserStore, revokeAiConsent } from "@/hooks/aiConsentGate";
import { themeKey } from "@/providers/ThemeProvider";
import { useConvex } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import {
  blockedTitle,
  deletionReasons,
  deletionFailed as failed,
} from "../../../../../../packages/shared/src/accountDeletion";
import { ROUTES, SUPPORT_EMAIL_URL } from "@/lib/constants";

const retry = "Sign in again before deleting your account.";

export function DeleteAccount({ id }: { id: string }) {
  const clerk = useClerk();
  const convex = useConvex();
  const [reasons, setReasons] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const remove = useReverification(async (sessionId: string) => {
    // Clerk may retry after its modal closes. Recheck the actual active session on each invocation.
    const user = clerk.user;
    if (user?.id !== id || clerk.session?.id !== sessionId) throw Error(retry);
    const blockers = await deletionReasons(convex.url, clerk.session, api.users.accountDeletionCheck);
    if (clerk.user?.id !== id || clerk.session?.id !== sessionId) throw Error(retry);
    if (blockers.length) {
      setReasons(blockers);
      return "blocked";
    }
    const apple = user.externalAccounts.some((account) => account.provider.toLowerCase().includes("apple"));
    await user.delete();
    return apple ? "apple" : "deleted";
  });

  async function confirm() {
    if (pending.current) return;
    const sessionId = clerk.session?.id;
    if (!sessionId || clerk.user?.id !== id) return setError(retry);
    pending.current = true;
    setError("");
    setBusy(true);
    setOpen(false); // Release the dialog focus trap before Clerk opens reverification.
    let result;
    try {
      result = await remove(sessionId);
      if (result === "blocked") {
        pending.current = false;
        setBusy(false);
        setOpen(true);
        return;
      }
      if (result !== "apple" && result !== "deleted") throw Error(failed);
    } catch (error) {
      pending.current = false;
      setBusy(false);
      if (isReverificationCancelledError(error)) return;
      const detail = (error as { errors?: { longMessage?: string; message?: string }[] })?.errors?.[0];
      setError(
        detail?.longMessage ||
          detail?.message ||
          (error instanceof Error && error.message === retry ? retry : failed),
      );
      setOpen(true);
      return;
    }

    // Keep financial recovery records for reconciliation, even after the session is gone.
    await revokeAiConsent(browserStore, `account:${id}`);
    try {
      window.localStorage.removeItem(themeKey(id));
    } catch {
      /* Storage unavailable. */
    }
    try {
      await clerk.signOut(() => undefined, { sessionId });
    } catch {
      /* Deletion may already have invalidated it. */
    }
    if (clerk.user && clerk.user.id !== id) return;
    window.alert(
      "Account Deleted\n\n" +
        (result === "apple"
          ? "Your Gettitonline account was deleted. To revoke Apple access manually, open iPhone Settings, select your Apple Account, choose Sign in with Apple, then remove Gettitonline."
          : "Your Gettitonline account was deleted. Personal marketplace data will be removed or anonymized shortly, except records that must be retained for legal, accounting, fraud-prevention, or dispute purposes."),
    );
    window.location.replace(ROUTES.HOME);
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setReasons([]);
        setError("");
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="destructive" disabled={busy}>
          Delete Account
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{reasons.length ? blockedTitle : "Delete Account"}</AlertDialogTitle>
          <AlertDialogDescription>
            {reasons.length ? (
              <span role="alert">
                {reasons.map((reason) => (
                  <span key={reason} className="mb-2 block">
                    {reason}
                  </span>
                ))}
                Need help?{" "}
                <a className="underline" href={SUPPORT_EMAIL_URL}>
                  Contact support
                </a>
                .
              </span>
            ) : (
              <>
                This permanently deletes your Gettitonline account and signs you out. This action cannot be
                undone.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          {!reasons.length && (
            <Button variant="destructive" onClick={confirm} disabled={busy}>
              Delete
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
