"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useQueries } from "convex/react";
import { aiSubjectFor, type RecommendationsReply } from "@gettitonline/shared";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { ProductGrid } from "@/components/product/ProductGrid";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { useAiActions } from "@/hooks/useAiActions";
import { useAiConsentGate } from "@/hooks/useAiConsentGate";
import { browserStore, isAiConsentAllowed, watchConsent } from "@/hooks/aiConsentGate";

function stocked(n: number) {
  return Number.isSafeInteger(n) && n > 0;
}
function available(p: Doc<"products">) {
  return (
    p.status === "active" &&
    stocked(p.quantity) &&
    p.availabilityStatus !== "out_of_stock" &&
    p.availabilityStatus !== "preorder" &&
    !p.preorder?.isPreorder &&
    (p.variantCombinations?.length
      ? p.variantCombinations.some((v) => v.status === "active" && stocked(v.stock))
      : (p.variants ?? []).every((v) => v.options.some((o) => o.quantity === undefined || stocked(o.quantity))))
  );
}

type Item = { productId: string; quantity: number; product: unknown };
export function Recommendations({ items }: { items?: Item[] }) {
  const { status, user } = useAccountAccess();
  const ai = useAiActions();
  // Retire the whole panel on a changed selection. Live product metadata isn't a cart edit.
  const fingerprint = JSON.stringify(
    items?.map((item) => JSON.stringify(item, (key, value) => (key === "product" ? undefined : value))).sort(),
  );
  const [initial, setInitial] = useState<string | undefined>(fingerprint);
  if (initial && initial !== fingerprint) setInitial(undefined);
  if (status === "signed-out" && items)
    return (
      <Link className="underline" href={ROUTES.SIGN_IN}>
        Sign in for cart recommendations
      </Link>
    );
  if (status !== "ready" || !user || ai.subject !== aiSubjectFor(user.clerkId)) return null;
  const ids = items && [...new Set(items.map((i) => i.productId))].sort();
  return (
    <Panel
      key={JSON.stringify([ai.subject, user._id, fingerprint])}
      seller={user._id}
      cart={JSON.stringify(ids)}
      automatic={!items || initial === fingerprint}
      ai={ai}
    />
  );
}

function Panel({
  seller,
  cart,
  automatic,
  ai: initialActions,
}: {
  seller: string;
  cart?: string;
  automatic: boolean;
  ai: ReturnType<typeof useAiActions>;
}) {
  // The panel key owns the request. Recreated callbacks must never trigger a paid call.
  const [ai] = useState(initialActions);
  const gate = useAiConsentGate(ai.subject);
  const [allowed, setAllowed] = useState<boolean>();
  const [attempt, retry] = useState(0);
  const [reply, setReply] = useState<RecommendationsReply | "error">();
  const ids = useMemo<string[] | undefined>(() => cart && JSON.parse(cart), [cart]);
  const enabled = allowed && (automatic || attempt > 0);

  useEffect(() => {
    let version = 0;
    const check = async () => {
      const current = ++version;
      const ok = await isAiConsentAllowed(browserStore, ai.subject, "dispute");
      if (current === version && ai.isCurrent()) {
        setAllowed(ok);
        if (!ok) setReply(undefined);
      }
    };
    const stop = watchConsent(check);
    void check();
    return () => {
      version++;
      stop();
    };
  }, [ai]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const load = async () => {
      try {
        const result = await ai.getRecommendations(ids ? { limit: 3, cartProductIds: ids } : { limit: 6 });
        if (live && ai.isCurrent() && (await isAiConsentAllowed(browserStore, ai.subject, "dispute")) && live)
          setReply(result);
      } catch {
        if (live && ai.isCurrent()) setReply("error");
      }
    };
    void load();
    return () => {
      live = false;
    };
  }, [ai, ids, enabled, attempt]);

  const productIds = useMemo(
    () =>
      !enabled || !reply || reply === "error" || (ids && reply.source !== "ai")
        ? []
        : [...new Set(reply.productIds)].filter((id) => !ids?.includes(id)).slice(0, ids ? 3 : 6),
    [reply, ids, enabled],
  );
  const requests = useMemo<Parameters<typeof useQueries>[0]>(() => {
    const queries: Parameters<typeof useQueries>[0] = {};
    if (productIds.length)
      queries.products = {
        query: api.products.getProductsByIds,
        args: { productIds },
      };
    return queries;
  }, [productIds]);
  const rows = useQueries(requests).products as Doc<"products">[] | Error | undefined;
  const products =
    rows instanceof Error
      ? []
      : rows?.filter((p) => p && productIds.includes(p._id) && p.sellerId !== seller && available(p));
  const error = reply === "error" || rows instanceof Error;
  const busy = allowed === undefined || (enabled && !error && (!reply || (productIds.length > 0 && !rows)));
  const refresh = async () => {
    if (allowed || !automatic) {
      setReply(undefined);
      retry((n) => n + 1);
    }
  };
  return (
    <section className="space-y-3 py-6">
      {gate.consentDialog}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">{ids ? "Pinkie’s Recommendation" : "Recommended for You"}</h2>
        {!busy && (
          <Button variant="outline" onClick={() => void gate.runWithConsent("dispute", refresh, () => {})}>
            {!enabled ? "Ask Pinkie" : error ? "Try Again" : "Refresh"}
          </Button>
        )}
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {busy
          ? "Finding recommendations…"
          : !allowed
            ? "Allow AI features to get recommendations."
            : !enabled
              ? "Cart changed. Ask Pinkie for new suggestions."
              : error
                ? "Recommendations are unavailable. Try again."
                : products?.length
                  ? reply && reply.reasoning
                  : ids
                    ? "No suitable recommendations for this cart right now."
                    : "Browse more products to get personalized recommendations."}
      </p>
      {enabled && !busy && !error && !!products?.length && <ProductGrid products={products} columns={3} />}
    </section>
  );
}
