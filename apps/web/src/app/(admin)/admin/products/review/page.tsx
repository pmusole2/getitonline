"use client";

import { useState } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import { api } from "../../../../../../../../convex/_generated/api";
import { useSubmission } from "@/components/disputes/shared";
import { ReviewDecision, type Decision, type Listing } from "@/components/admin/ReviewDecision";
import { Input } from "@/components/ui/input";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";
import { aiFailureMessage } from "@gettitonline/shared";
import { useAiActions } from "@/hooks/useAiActions";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";

export default function ListingReviewPage() {
  const access = useAccountAccess();
  const { user } = access;
  if (access.status !== "ready" || !user)
    return <AccountAccessNotice access={access} heading="Listing review" signInMessage="Sign in to review listings." />;
  if (user.role !== "admin" && user.role !== "moderator")
    return <Card><CardHeader><CardTitle>Access Restricted</CardTitle></CardHeader></Card>;
  return <Queue key={user._id} user={user} />;
}

function Queue({ user }: { user: AccountUser }) {
  const reviewerId = user._id;
  const [status, setStatus] = useState<"pending_review" | "changes_requested">("pending_review");
  const [search, setSearch] = useState("");
  const [selected, select] = useState<Listing[]>([]);
  const [draft, setDraft] = useState<{ rows: Listing[]; bulk: boolean } | null>(null);
  const { busy, run, notice, setNotice } = useSubmission();
  const client = useConvex();
  const bulkReview = useMutation(api.products.bulkReviewListings);
  const listings = useQuery(api.products.getPendingReviewListings, { reviewerId, status });
  const visible = listings?.filter(r => [r.title, r.description, r.seller?.displayName, r.category?.name]
    .some(field => field?.toLowerCase().includes(search.trim().toLowerCase())));
  const versions = new Map(visible?.map(r => [r._id, r.updatedAt]));
  const retained = selected.filter(r => versions.has(r._id));
  if (visible && retained.length !== selected.length) select(retained);
  const reviewListing = useMutation(api.products.reviewListing);
  const [runningAiFor, setRunningAiFor] = useState<string | null>(null);
  const ai = useAiActions();
  const aiGate = useAiConsentGate(ai.subject);

  function open(rows: Listing[], bulk: boolean) {
    setNotice("");
    setDraft({ rows, bulk });
  }

  function submit(args: Decision) {
    if (!draft) return;
    const { rows, bulk } = draft;
    void run(async current => {
      // Query individual products because the subscribed queue can be served from cache.
      const latest = await Promise.all(rows.map(r => client.query(api.products.getProduct, { productId: r._id })));
      if (!current()) return;
      const stale = rows.filter((r, i) => !versions.has(r._id) || versions.get(r._id) !== r.updatedAt ||
        r.status !== status || latest[i]?.status !== status ||
        latest[i]?.updatedAt !== r.updatedAt || latest[i]?._id !== r._id);
      if (stale.length) {
        setNotice("Nothing submitted. Changed or unavailable — " + stale.map(r => r.title).join(", "));
        select([]);
        setDraft(null);
        return;
      }
      let message;
      if (bulk) {
        const result = await bulkReview({ reviewerId, productIds: rows.map(r => r._id), ...args });
        const skipped = rows.filter(r => !result.updatedProductIds.includes(r._id));
        message = "Updated " + result.updatedCount + " of " + rows.length + "." +
          (skipped.length ? " Skipped — " + skipped.map(r => r.title).join(", ") : "");
      } else {
        const result = await reviewListing({ reviewerId, productId: rows[0]._id, ...args });
        if (result?._id !== rows[0]._id) throw Error();
        message = "Review saved for " + rows[0].title + ".";
      }
      if (!current()) return;
      setNotice(message);
      select(previous => previous.filter(r => !rows.some(item => item._id === r._id)));
      setDraft(null);
    }, "Review unconfirmed. Check the queue before retrying.");
  }

  const handleAiModeration = async (listing: Listing) => {
    if (!user) {
      return;
    }

    // Busy is set only when the action starts, so a disclosure that is still open never leaves the row stuck on running.
    await aiGate.runWithConsent(
      "listing_moderation",
      async () => {
        setRunningAiFor(listing._id);
        try {
          // The backend reads the stored listing, so only its id is sent.
          const result = await ai.moderateListing({ productId: listing._id });
          // A result for a previous account is not shown to the account that is active now.
          if (!ai.isCurrent()) return;
          if (result.saved) {
            toast.success(`AI moderation saved a ${result.status} result. ${result.summary}`);
          } else {
            // The fallback is not saved and is not a moderation decision.
            toast.error(`${result.summary} Nothing was saved.`);
          }
        } catch (error: unknown) {
          const message = aiFailureMessage(error);
          if (message !== null && ai.isCurrent()) {
            toast.error(message);
          }
        } finally {
          // Keyed by the listing, so this clears only this listing's busy mark, never another running check.
          setRunningAiFor((current) =>
            current === listing._id ? null : current,
          );
        }
      },
      () => undefined,
    );
  };

  return (
    <div className="space-y-6">
      {aiGate.consentDialog}
      <div>
        <h1 className="text-3xl font-bold">Listing Review</h1>
        <p className="text-muted-foreground">
          Review vendor and company listings before they become public.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Review queue</CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Review status" className="rounded-md border bg-background p-2"
              value={status} onChange={e => { setStatus(e.target.value as typeof status); select([]); }}>
              <option value="pending_review">Pending review</option>
              <option value="changes_requested">Changes requested</option>
            </select>
            <Input aria-label="Search listings" className="max-w-xs" placeholder="Search listings"
              value={search} onChange={e => setSearch(e.target.value)}/>
            <Button disabled={!retained.length || busy} onClick={() => open(retained, true)}>
              {"Review selected (" + retained.length + ")"}
            </Button>
          </div>
          {!draft && <p role="status">{notice}</p>}
          {draft && <ReviewDecision {...draft} busy={busy} notice={notice} submit={submit}
            close={() => { setDraft(null); setNotice(""); }}/> }
        </CardHeader>
        <CardContent>
          {!visible ? <Skeleton className="h-48" /> : visible.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Select</TableHead>
                  <TableHead>Listing</TableHead>
                  <TableHead>Store</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>AI</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((listing) => (
                  <TableRow key={listing._id} id={`listing-${listing._id}`} className="scroll-mt-20 target:bg-accent">
                    <TableCell>
                      <input type="checkbox" aria-label={"Select " + listing.title}
                        checked={retained.some(r => r._id === listing._id)}
                        onChange={e => select(e.target.checked ? [...retained, listing] : retained.filter(r => r._id !== listing._id))}/>
                    </TableCell>
                    <TableCell>
                      <div>
                        <p className="font-medium">{listing.title}</p>
                        <p className="text-sm text-muted-foreground">
                          {listing.price.toLocaleString()} ZMW
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>{listing.seller?.displayName ?? "Unknown store"}</TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        {listing.status === "pending_review"
                          ? "Pending Review"
                          : "Changes Requested"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {listing.aiModerationStatus ? (
                        <Badge
                          variant={
                            listing.aiModerationStatus === "flagged"
                              ? "destructive"
                              : listing.aiModerationStatus === "error"
                                ? "outline"
                                : "default"
                          }
                        >
                          {listing.aiModerationStatus}
                        </Badge>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          Not analyzed
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" onClick={() => open([listing], false)}>Review</Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={runningAiFor === listing._id}
                          onClick={() => void handleAiModeration(listing)}
                        >
                          {runningAiFor === listing._id ? "Running AI..." : "Run AI Check"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              No matching listings.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
