"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ConvexError } from "convex/values";
import { useConvex, useQueries } from "convex/react";
import {
  checkoutPayerPhoneValid,
  type MobileMoneyProvider,
} from "@gettitonline/shared";
import { api } from "../../../../convex/_generated/api";
import {
  browserCheckoutStorage,
  checkoutStorageKey,
  createCheckoutRecord,
  isCheckoutSuccess,
  isCollectionFailure,
  normalizeCheckoutSelectors,
  parseCheckoutRecord,
  walletBalanceCents,
  type CheckoutQuote,
  type CheckoutQuoteResult,
  type CheckoutRecord,
  type CheckoutSelectors,
  type CheckoutStatus,
  type CheckoutStorage,
  type ExpectedPurchase,
} from "@/lib/walletCheckoutState";

export interface WalletCheckoutOptions {
  // Supplied only by the ready, verified account gate. Both subject and profile belong in the owner key.
  owner: string | null;
  selectors: CheckoutSelectors | null;
  cartIdentity: string;
  mergeReady: boolean;
  available: boolean;
  balance: number | undefined;
  mobileMoney?: { phone: string; operator: MobileMoneyProvider | null };
  storage?: CheckoutStorage;
}

// Only errors from the initiation call qualify. These are rejected before
// provider transport and before commit (including rolled-back mutations).
function denialReason(error: unknown): string | null {
  if (!(error instanceof ConvexError)) {
    return null;
  }
  const code: unknown = error.data?.code;
  switch (code) {
    case "evidence_review":
      return "This attempt was not charged. This order has earlier payment activity that needs checking. Contact support and do not pay again.";
    case "wallet_frozen":
      return "Your wallet is frozen. Contact support.";
    case "wallet_inactive":
      return "Your wallet is inactive. Contact support.";
    case "wallet_missing":
      return "No wallet was found for this account. Contact support.";
    case "wallet_malformed":
      return "Your wallet balance could not be verified. Contact support.";
    case "order_not_owned":
      return "This order does not belong to the signed-in account.";
    case "promo_invalid":
      return "The promo code is no longer valid for this purchase.";
    case "invalid_destination":
      return "Check the mobile money number and network.";
    case "invalid_amount":
    case "malformed_money":
      return "The payment amount could not be verified. Contact support.";
    case "empty":
      return "There are no items to pay for.";
    case "invalid_variant":
    case "invalid_addon":
      return "A selected option is unavailable. Review the items.";
    case "invalid_delivery":
    case "invalid_pickup":
      return "Check your delivery method and pickup point.";
    case "insufficient_stock":
    case "unavailable":
      return "An item is no longer available in the requested quantity.";
    case "malformed_catalog":
      return "The listing details could not be verified. Contact support.";
    case "self_purchase":
      return "You cannot buy your own listing.";
    case "invalid_request":
      return "The payment details are invalid. Check the order and shipping address.";
    case "quote_mismatch":
      return "The quote changed. Review the current total.";
    case "order_overlap":
      return "Another payment covers this order. Check your orders before paying again (order_overlap).";
    case "not_started":
      return "The payment provider is unavailable. Try later (not_started).";
    case "payments_disabled":
      return "Payments are temporarily unavailable (payments_disabled).";
    case "loyalty_invalid":
      return "Check your available loyalty points (loyalty_invalid).";
    case "order_not_pending":
      return "This order is no longer awaiting payment.";
    case "insufficient_funds":
      return "Your wallet balance no longer covers this payment.";
    default:
      return null;
  }
}

interface Retained {
  record: CheckoutRecord;
  raw: string;
  expected?: ExpectedPurchase;
}

interface RetirementHold {
  retained: Retained;
  work: object | null;
}

type RestorationOutcome = "restored" | "unresolved" | "conflict";
type RetirementOutcome = "retired" | RestorationOutcome;

// Preserve both the native acknowledgement gap and unresolved compensation across module-local
// remounts/owner changes. An idle hold can be reclaimed by explicit current-owner recovery.
// This is neither durable storage nor a cross-tab lock; it grants no purchase authority.
const retirementHolds = new Map<string, RetirementHold>();

// An empty slot alone is never proof. A remount can observe a request before
// the initiating page finishes removing it after a definitive rejection.
const lateDenials = new Map<
  string,
  { raw: string; reason: string; code?: string }
>();

interface View {
  loaded: boolean;
  blocked: boolean;
  busy: boolean;
  retained: Retained | null;
  error: string | null;
  errorCode?: string;
  completed?: CheckoutRecord;
  reviewOrderId?: string;
  outcome: "idle" | "held" | "success" | "mismatch";
  status: CheckoutStatus | undefined;
}

const EMPTY: View = {
  loaded: false,
  blocked: false,
  busy: false,
  retained: null,
  error: null,
  outcome: "idle",
  status: undefined,
};

interface Facts {
  token: object;
  binding: string;
  selectors: CheckoutSelectors | null;
  quote: CheckoutQuote | null;
  available: boolean;
  eligible: boolean;
}

interface Session {
  active: boolean;
  facts: Facts | null;
  work: object | null;
  retained: Retained | null;
  loaded: boolean;
  blocked: boolean;
  approval: Facts | null;
}

export interface WalletCheckoutState extends View {
  quote: CheckoutQuote | null;
  quoteError: string | null;
  approved: boolean;
  canApprove: boolean;
  canSubmit: boolean;
  approve(): void;
  submit(): Promise<void>;
  refresh(): Promise<void>;
  failed: boolean;
  retry(): Promise<void>;
}

export function useWalletCheckout(
  options: WalletCheckoutOptions,
): WalletCheckoutState {
  const convex = useConvex();
  const storage = options.storage ?? browserCheckoutStorage;
  const owner = options.owner;
  const key = owner ? checkoutStorageKey(owner) : null;
  const committed = useRef<Session | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState<View>(EMPTY);
  const [approval, setApproval] = useState<Facts | null>(null);
  const [replacement, setReplacement] = useState<{
    selection: string;
    previousKey: string;
    quote: CheckoutQuote;
  } | null>(null);
  const {
    street = "",
    city = "",
    province = "",
    country = "",
    phone = "",
  } = options.selectors?.shippingAddress ?? {};
  const { deliveryMethodId, pickupPointId, promoCode, loyaltyPoints } =
    options.selectors ?? {};
  const source = options.selectors?.source;
  const orderId =
    options.selectors?.source === "pending_orders"
      ? options.selectors.orderIds[0]
      : undefined;
  const selectors = useMemo(
    () =>
      source
        ? normalizeCheckoutSelectors({
            ...(source === "pending_orders"
              ? { source, orderIds: [orderId!] }
              : { source }),
            shippingAddress: { street, city, province, country, phone },
            deliveryMethodId,
            pickupPointId,
            promoCode,
            loyaltyPoints,
          })
        : null,
    [
      source,
      orderId,
      street,
      city,
      province,
      country,
      phone,
      deliveryMethodId,
      pickupPointId,
      promoCode,
      loyaltyPoints,
    ],
  );
  const selection = JSON.stringify([
    selectors,
    options.cartIdentity,
    options.mergeReady,
  ]);
  const requestId = view.retained?.record.requestId;
  const requests = useMemo(() => {
    const next: Parameters<typeof useQueries>[0] = {};
    if (owner && selectors && options.mergeReady) {
      next.quote = { query: api.checkoutQuote.quoteCheckout, args: selectors };
    }

    if (owner && requestId) {
      next.status = {
        query: api.paymentReconciliation.getStatus,
        args: { requestId },
      };
    }
    return next;
  }, [owner, selectors, options.mergeReady, requestId]);
  const results = useQueries(requests);
  const result: CheckoutQuoteResult | Error | undefined = results.quote;
  const liveQuote: CheckoutQuote | null =
    result && !(result instanceof Error) && result.ok === true
      ? result.quote
      : null;
  const candidate =
    replacement?.selection === selection &&
    replacement.previousKey === liveQuote?.quoteKey
      ? replacement.quote
      : liveQuote;
  const quote =
    candidate &&
    candidate.source === source &&
    (source !== "pending_orders" ||
      (candidate.orderIds?.length === 1 && candidate.orderIds[0] === orderId))
      ? candidate
      : null;
  const balance = walletBalanceCents(options.balance);
  const mobile = options.mobileMoney;
  const operator = mobile?.operator;
  const payer = mobile?.phone.trim();
  const eligible = Boolean(
    owner &&
    (!orderId || orderId !== view.reviewOrderId) &&
    selectors &&
    options.mergeReady &&
    quote &&
    (mobile
      ? operator && checkoutPayerPhoneValid(payer) && quote.totalAmountCents > 0
      : balance !== null && balance >= quote.totalAmountCents),
  );
  const binding = JSON.stringify([
    selection,
    quote?.quoteKey ?? null,
    quote?.totalAmountCents,
    operator,
    payer,
  ]);
  const token = useMemo(
    () => ({ binding, available: options.available, eligible }),
    [binding, options.available, eligible],
  );
  const facts = useMemo<Facts>(
    () => ({
      token,
      binding,
      selectors,
      quote,
      available: options.available,
      eligible,
    }),
    [token, binding, selectors, quote, options.available, eligible],
  );

  // Ownership is published only at commit. Cleanup/setup always creates a new object, including StrictMode and ABA.
  useLayoutEffect(() => {
    const next: Session = {
      active: true,
      facts: null,
      work: null,
      retained: null,
      loaded: false,
      blocked: false,
      approval: null,
    };
    committed.current = next;
    setSession(next);
    setView(EMPTY);
    setApproval(null);
    setReplacement(null);

    return () => {
      next.active = false;
      next.approval = null;
      if (committed.current === next) {
        committed.current = null;
      }
    };
  }, [convex, owner, storage]);

  useLayoutEffect(() => {
    const current = committed.current;
    if (!current) {
      return;
    }

    if (
      current.facts?.token !== facts.token ||
      !facts.eligible ||
      !facts.available
    ) {
      current.approval = null;
      setApproval(null);
    }
    current.facts = facts;
  }, [facts, session, convex, owner, storage]);

  const current = useCallback((target: Session | null): target is Session => {
    return target !== null && target.active && committed.current === target;
  }, []);

  const owns = useCallback(
    (target: Session, work: object, retained: Retained): boolean => {
      return (
        current(target) && target.work === work && target.retained === retained
      );
    },
    [current],
  );

  const publish = useCallback(
    (target: Session, patch: Partial<View>): void => {
      if (current(target)) {
        setView((previous) =>
          current(target)
            ? {
                ...previous,
                ...("error" in patch && { errorCode: undefined }),
                ...patch,
              }
            : previous,
        );
      }
    },
    [current],
  );

  // Compensation may outlive its session, but must still own the exact hold/work at every boundary.
  // Confirm the SAME token after writing; a returned host write alone does not prove restoration.
  const restore = useCallback(
    async (hold: RetirementHold, work: object): Promise<RestorationOutcome> => {
      const held = (): boolean =>
        key !== null && retirementHolds.get(key) === hold && hold.work === work;

      if (!key || !held()) {
        return "unresolved";
      }
      try {
        const raw = await storage.getItem(key);
        if (!held()) {
          return "unresolved";
        }
        if (raw !== null && raw !== hold.retained.raw) {
          return "conflict";
        }
        if (raw === null) {
          await storage.setItem(key, hold.retained.raw);
          if (!held()) {
            return "unresolved";
          }
        }
        const confirmed = await storage.getItem(key);
        if (!held()) {
          return "unresolved";
        }

        return confirmed === hold.retained.raw
          ? "restored"
          : confirmed === null
            ? "unresolved"
            : "conflict";
      } catch {
        return "unresolved";
      }
    },
    [key, storage],
  );

  const retire = useCallback(
    async (
      target: Session,
      work: object,
      retained: Retained,
      proof: typeof isCheckoutSuccess,
    ): Promise<RetirementOutcome> => {
      if (!key || !owns(target, work, retained)) {
        return "unresolved";
      }
      const previous = retirementHolds.get(key);
      if (
        previous &&
        (previous.retained !== retained || previous.work !== null)
      ) {
        return "unresolved";
      }
      const hold = previous ?? { retained, work: null };
      hold.work = work;
      retirementHolds.set(key, hold);
      const held = (): boolean =>
        retirementHolds.get(key) === hold && hold.work === work;
      const owned = (): boolean => held() && owns(target, work, retained);
      let outcome: RetirementOutcome = "unresolved";
      const compensate = async (): Promise<RestorationOutcome> => {
        outcome = await restore(hold, work);

        return outcome;
      };

      try {
        // A recovered hold with an empty slot must regain confirmed storage before retirement.
        // Null is not proof that the earlier native removal safely completed.
        const raw = await storage.getItem(key);
        if (!owned() || raw !== retained.raw) {
          outcome = await compensate();
          if (!owned() || outcome !== "restored") {
            return outcome;
          }
        }
        const before = await convex.query(api.paymentReconciliation.getStatus, {
          requestId: retained.record.requestId,
        });
        if (!owned() || !proof(before, retained.record, retained.expected)) {
          if (owned()) {
            publish(target, { status: before });
          }

          return await compensate();
        }

        // Re-read after proof: a newer identity must never be deleted or overwritten.
        const beforeRaw = await storage.getItem(key);
        if (!owned() || beforeRaw !== retained.raw) {
          return await compensate();
        }
        outcome = "unresolved";
        await storage.removeItem(key, retained.raw);
        if (!owned()) {
          return await compensate();
        }
        const after = await convex.query(api.paymentReconciliation.getStatus, {
          requestId: retained.record.requestId,
        });
        if (!owned() || !proof(after, retained.record, retained.expected)) {
          if (owned()) {
            publish(target, { status: after });
          }

          return await compensate();
        }
        const afterRaw = await storage.getItem(key);
        if (!owned() || afterRaw !== null) {
          return await compensate();
        }

        target.retained = null;
        target.approval = null;
        setApproval(null);
        publish(target, { retained: null, status: undefined });
        outcome = "retired";

        return outcome;
      } catch {
        return await compensate();
      } finally {
        if (held()) {
          if (outcome === "retired" || outcome === "restored") {
            retirementHolds.delete(key);
          } else {
            // Retain identity, release only the completed work claim so foreground recovery stays live.
            hold.work = null;
          }
        }
        if (owns(target, work, retained)) {
          publish(target, {
            outcome: "held",
            error:
              outcome === "conflict"
                ? "Checkout storage contains a different identity. Keep this checkout and contact support."
                : "Checkout retirement could not be verified. Keep this checkout and refresh or contact support.",
          });
        }
      }
    },
    [key, owns, storage, convex, restore, publish],
  );

  const observe = useCallback(
    async (
      target: Session,
      work: object,
      retained: Retained,
      refresh: boolean,
    ): Promise<void> => {
      try {
        const selector = { requestId: retained.record.requestId };
        const status = refresh
          ? await convex.action(api.paymentReconciliation.refresh, selector)
          : await convex.query(api.paymentReconciliation.getStatus, selector);
        if (!owns(target, work, retained)) {
          return;
        }

        publish(target, { status, outcome: "held", error: null });
        if (isCheckoutSuccess(status, retained.record, retained.expected)) {
          if (
            (await retire(target, work, retained, isCheckoutSuccess)) ===
              "retired" &&
            current(target) &&
            target.work === work
          ) {
            publish(target, {
              outcome: "success",
              completed: retained.record,
              error: null,
            });
          }
        }
      } catch {
        if (owns(target, work, retained)) {
          publish(target, {
            outcome: "held",
            error:
              "Status could not be verified. Keep this checkout and refresh or contact support.",
          });
        }
      }
    },
    [convex, owns, publish, retire, current],
  );

  useEffect(() => {
    const target = committed.current;
    if (!target || !owner || !key) {
      return;
    }
    const work = {};
    target.work = work;

    void (async () => {
      try {
        // Publish the existing hold even if native reads now fail or a different token appears.
        // Neither host failure nor another raw identity resolves the original uncertain request.
        const held = retirementHolds.get(key);
        if (held) {
          target.retained = held.retained;
          publish(target, { retained: held.retained, outcome: "held" });
        }
        const raw = await storage.getItem(key);
        if (!current(target) || target.work !== work) {
          return;
        }
        const latestHold = retirementHolds.get(key);
        if (latestHold) {
          target.retained = latestHold.retained;
          publish(target, {
            retained: latestHold.retained,
            outcome: "held",
            error:
              raw !== null && raw !== latestHold.retained.raw
                ? "Checkout storage contains a different identity. Keep this checkout and contact support."
                : null,
          });
        } else if (raw !== null) {
          const record = parseCheckoutRecord(raw);
          if (!record) {
            throw new Error("invalid retained record");
          }

          const retained = { raw, record };
          target.retained = retained;
          publish(target, { retained, outcome: "held" });
          await observe(target, work, retained, false);
        }
        if (!current(target) || target.work !== work) {
          return;
        }
        target.loaded = true;
        publish(target, { loaded: true });
      } catch {
        if (!current(target) || target.work !== work) {
          return;
        }
        target.loaded = true;
        target.blocked = target.retained === null;
        publish(target, {
          blocked: target.blocked,
          error:
            "Secure checkout storage is unavailable or contains an invalid record. Contact support before paying.",
          loaded: true,
        });
      } finally {
        if (current(target) && target.work === work) {
          target.work = null;
          publish(target, { busy: false });
        }
      }
    })();
    // The session owns this one bounded recovery read; selectors/availability do not restart it.
  }, [convex, owner, storage, key, current, publish, observe]);

  // A push is a wake-up, never authority to retire. Reuse the same bounded
  // verification as reload. Defer pushes received during initiation or refresh.
  const live: CheckoutStatus | Error | undefined = results.status;
  const seen = useRef<CheckoutStatus | undefined>(undefined);
  useEffect(() => {
    const retained = view.retained;
    if (
      !current(session) ||
      !retained ||
      session.retained !== retained ||
      session.work ||
      !view.loaded ||
      view.busy ||
      !live ||
      live instanceof Error ||
      live === seen.current ||
      (live.result === "found" && live.requestId !== requestId)
    ) {
      return;
    }
    seen.current = live;
    const work = {};
    session.work = work;
    publish(session, { busy: true });
    void observe(session, work, retained, false).finally(() => {
      if (current(session) && session.work === work) {
        session.work = null;
        publish(session, { busy: false });
      }
    });
  }, [
    current,
    live,
    observe,
    publish,
    requestId,
    session,
    view.busy,
    view.loaded,
    view.retained,
  ]);

  function approve(): void {
    if (
      !current(session) ||
      session.facts?.token !== facts.token ||
      !facts.available ||
      !facts.eligible ||
      !session.loaded ||
      session.blocked ||
      session.retained ||
      session.work
    ) {
      return;
    }
    session.approval = facts;
    setApproval(facts);
    publish(session, { outcome: "idle", error: null });
  }

  async function submit(): Promise<void> {
    const target = session;
    if (
      !current(target) ||
      target.facts?.token !== facts.token ||
      target.approval?.token !== facts.token ||
      !facts.available ||
      !facts.eligible ||
      !facts.selectors ||
      !facts.quote ||
      !target.loaded ||
      target.blocked ||
      target.retained ||
      target.work ||
      !key ||
      retirementHolds.has(key)
    ) {
      return;
    }

    const work = {};
    target.work = work; // Claim synchronously before any storage/SDK boundary.
    publish(target, { busy: true, error: null });
    const { selectors: approvedSelectors, quote: approvedQuote } = facts;

    const dispatch = async () => {
      if (
        !current(target) ||
        target.work !== work ||
        target.approval?.token !== facts.token ||
        retirementHolds.has(key)
      ) {
        return;
      }
      const destination =
        mobile && operator && payer ? { phone: payer, operator } : null;
      if (mobile && !destination) {
        return;
      }
      const record = createCheckoutRecord(
        destination ? "checkout_collection" : "wallet_purchase",
      );
      if (approvedSelectors.source === "pending_orders") {
        record.source = approvedSelectors.source;
        record.orderId = approvedSelectors.orderIds[0];
        record.amountCents = approvedQuote.totalAmountCents;
        record.quoteKey = approvedQuote.quoteKey;
      }
      const retained: Retained = {
        record,
        raw: JSON.stringify(record),
        expected: {
          amountCents: approvedQuote.totalAmountCents,
          quoteKey: approvedQuote.quoteKey,
        },
      };
      const previous = await storage.getItem(key);
      if (!current(target) || target.work !== work) {
        return;
      }
      const latest = await storage.getItem(key);
      if (!current(target) || target.work !== work) {
        return;
      }
      if (previous !== null || latest !== null) {
        target.blocked = true;
        publish(target, {
          blocked: true,
          error:
            "A retained checkout already exists. Reload to observe it before paying.",
        });
        return;
      }
      target.retained = retained;
      publish(target, { retained, outcome: "held" });
      lateDenials.delete(key);
      await storage.setItem(key, retained.raw);
      if (!owns(target, work, retained)) {
        return;
      }
      const persisted = await storage.getItem(key);
      if (!owns(target, work, retained)) {
        return;
      }
      if (persisted !== retained.raw) {
        throw new Error("persistence not confirmed");
      }
      // Styling and captured callbacks cannot authorize dispatch. Revalidate the actual committed approval.
      if (
        target.facts?.token !== facts.token ||
        target.approval?.token !== facts.token ||
        !target.facts.available ||
        !target.facts.eligible
      ) {
        return;
      }

      const request = {
        ...approvedSelectors,
        requestId: record.requestId,
        expectedQuoteKey: approvedQuote.quoteKey,
      };
      // A definitive rejection has no accounting proof to recover. Even after
      // navigation, remove only this exact value under its original owner key.
      const releaseDenied = async (
        reason: string,
        code?: string,
      ): Promise<boolean> => {
        if ((await storage.getItem(key)) !== retained.raw) {
          throw new Error("Checkout identity changed");
        }
        await storage.removeItem(key, retained.raw);
        if ((await storage.getItem(key)) !== null) {
          throw new Error("Checkout removal not confirmed");
        }
        if (!owns(target, work, retained)) {
          lateDenials.set(key, { raw: retained.raw, reason, code });
          return false;
        }
        target.retained = null;
        target.approval = null;
        setApproval(null);
        publish(target, { retained: null, status: undefined });
        return true;
      };
      let result;
      try {
        result = destination
          ? await convex.action(
              api.checkoutCollection.initiateCheckoutCollection,
              { ...request, ...destination },
            )
          : await convex.mutation(
              api.paymentOperations.purchaseWithWallet,
              request,
            );
      } catch (error) {
        const reason = denialReason(error);
        if (!reason) {
          throw error;
        }
        const code =
          error instanceof ConvexError ? error.data?.code : undefined;
        if (await releaseDenied(reason, code)) {
          publish(target, {
            outcome: "idle",
            error: reason,
            errorCode: code,
            ...(code === "evidence_review"
              ? { reviewOrderId: record.orderId }
              : {}),
          });
        }
        return;
      }
      if (
        result.ok === false &&
        result.code === "quote_mismatch" &&
        result.quote?.quoteKey
      ) {
        if (
          await releaseDenied(
            "The quote changed. Review the current quote and explicitly approve again.",
          )
        ) {
          if (
            !current(target) ||
            target.work !== work ||
            target.facts?.token !== facts.token
          ) {
            return;
          }
          setReplacement({
            selection,
            previousKey: approvedQuote.quoteKey,
            quote: result.quote,
          });
          publish(target, {
            outcome: "mismatch",
            error:
              "The quote changed. Review the current quote and explicitly approve again.",
          });
        }
        return;
      }
      if (!owns(target, work, retained)) {
        return;
      }
      target.approval = null;
      setApproval(null);
      if (result.ok !== true) {
        throw new Error("Unverified initiation");
      }
      retained.expected = {
        quoteKey: approvedQuote.quoteKey,
        operationId: result.operationId,
        amountCents: approvedQuote.totalAmountCents,
        orderIds: "orderIds" in result ? result.orderIds : undefined,
      };
      // Initiation is never accounting proof, even when its status says succeeded.
      await observe(target, work, retained, false);
    };
    try {
      const locks = typeof navigator !== "undefined" && navigator.locks;
      if (locks) {
        // Never queue a stale second click behind a completed checkout.
        await locks.request(key, { ifAvailable: true }, async (lock) => {
          if (lock) {
            await dispatch();
          } else if (current(target)) {
            target.blocked = true;
            target.approval = null;
            setApproval(null);
            publish(target, {
              blocked: true,
              error:
                "Checkout is active in another tab. Reload to check its status.",
            });
          }
        });
      } else {
        await dispatch();
      }
    } catch {
      if (!current(target) || target.work !== work) {
        return;
      }
      target.approval = null;
      setApproval(null);
      if (target.retained) {
        publish(target, {
          error:
            "Checkout is retained. Its outcome is not yet verified; refresh or contact support.",
          outcome: "held",
        });
      } else {
        target.blocked = true;
        publish(target, {
          blocked: true,
          error:
            "Secure randomness or storage is unavailable. No purchase was sent.",
        });
      }
    } finally {
      if (current(target) && target.work === work) {
        target.work = null;
        publish(target, { busy: false });
      }
    }
  }

  async function refresh(): Promise<void> {
    const target = session;
    if (!current(target) || target.work || !target.retained) {
      return;
    }
    const retained = target.retained;
    const work = {};
    target.work = work;
    publish(target, { busy: true });
    try {
      if (key && lateDenials.get(key)?.raw === retained.raw) {
        const raw = await storage.getItem(key);
        const denial = lateDenials.get(key);
        if (!owns(target, work, retained)) {
          return;
        }
        if (
          raw === null &&
          denial?.raw === retained.raw &&
          !retirementHolds.has(key)
        ) {
          target.retained = null;
          publish(target, {
            retained: null,
            status: undefined,
            outcome: "idle",
            error: denial.reason,
            errorCode: denial.code,
            ...(denial.code === "evidence_review"
              ? { reviewOrderId: retained.record.orderId }
              : {}),
          });
          return;
        }
      }
      await observe(target, work, retained, true);
    } catch {
      if (owns(target, work, retained)) {
        publish(target, {
          error:
            "Cannot verify checkout storage. Keep this payment and contact support.",
        });
      }
    } finally {
      if (current(target) && target.work === work) {
        target.work = null;
        publish(target, { busy: false });
      }
    }
  }

  const failed = Boolean(
    view.retained &&
    view.status &&
    isCollectionFailure(
      view.status,
      view.retained.record,
      view.retained.expected,
    ),
  );
  async function retry(): Promise<void> {
    const target = session;
    if (
      !failed ||
      !current(target) ||
      target.work ||
      !target.retained ||
      target.retained !== view.retained
    ) {
      return;
    }
    const work = {};
    target.work = work;
    publish(target, { busy: true });
    try {
      if (
        (await retire(target, work, target.retained, isCollectionFailure)) ===
        "retired"
      ) {
        publish(target, { outcome: "idle", error: null });
      }
    } finally {
      if (current(target) && target.work === work) {
        target.work = null;
        publish(target, { busy: false });
      }
    }
  }

  const approved =
    approval !== null &&
    approval.token === facts.token &&
    options.available &&
    eligible;
  const canApprove =
    view.loaded &&
    !view.busy &&
    !view.retained &&
    !view.blocked &&
    eligible &&
    options.available;
  const quoteError =
    result instanceof Error
      ? "Quote could not be loaded. Correct your selections or try again later."
      : result && !result.ok
        ? `Quote unavailable (${result.code}). Correct the address, delivery or selected promo code.`
        : null;

  return {
    quote,
    quoteError,
    approved,
    canApprove,
    canSubmit: approved && canApprove,
    approve,
    submit,
    refresh,
    failed,
    retry,
    ...view,
  };
}
