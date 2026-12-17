import test from "node:test";
import assert from "node:assert/strict";
import { act, createElement, useLayoutEffect } from "react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { createFakeConvexClient, mountUnderConvex, deliver } from "../../../../tests/support/realReactRender";
import { createFakeActionCtx, invokeFakeFunction } from "../../../../tests/support/convexFakeActionCtx";
import { createDb, createCtx } from "../../../../tests/support/convexFakeDb";
import * as providerOperations from "../../../../convex/providerOperations";
import * as paymentReconciliation from "../../../../convex/paymentReconciliation";
import { topUpCents, useWalletOperation } from "./useWalletOperation";

test("decimal text must survive integer cents and numeric major storage", () => {
  assert.equal(topUpCents("000.01"), 1);
  assert.equal(topUpCents("10.2"), 1020);
  assert.equal(topUpCents("84000000000001.00"), 8400000000000100);
  for (const text of ["0", "-1", ".1", "1.", "1.111", "1e2", " 1", "84000000000004.15", "90071992547409.92"])
    assert.equal(topUpCents(text), null);
});

const key = "@gettit/web-wallet-operation/v1/a";
const statusName = "paymentReconciliation:getStatus";
const phone = "0960000000";
const submit = (op: ReturnType<typeof useWalletOperation>) => op.topUp("1.29", phone, "mtn");
function setup(t: test.TestContext) {
  const storage = new Map<string, string>();
  const client = createFakeConvexClient();
  const root = mountUnderConvex(client);
  t.after(() => root.unmount());
  Object.assign(window, {
    addEventListener() {},
    removeEventListener() {},
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    },
  });
  let tail = Promise.resolve();
  let locks = 0;
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (_key: string, work: () => Promise<void>) => {
        locks++;
        return (tail = tail.then(work));
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(navigator, "locks");
  });
  const views: ReturnType<typeof useWalletOperation>[] = [];
  function Probe({ owner, enabled, index }: { owner: string; enabled: boolean; index: number }) {
    const op = useWalletOperation(owner, enabled);
    useLayoutEffect(() => {
      views[index] = op;
    });
    return null;
  }
  const render = (owner = "a", enabled = true, count = 1) =>
    root.render(
      Array.from({ length: count }, (_, index) =>
        createElement(Probe, { owner, enabled, index, key: owner + index }),
      ),
    );
  return {
    locks: () => locks,
    storage,
    render,
    views,
    client,
    action: (action: unknown) => Object.assign(client.client, { action }),
  };
}

test("two tabs and repeated confirmation share a durable opaque id, live proof survives remount with payments off", async (t) => {
  const { storage, views, render, client, action, locks } = setup(t);
  const calls: string[] = [];
  action((fn: Parameters<typeof getFunctionName>[0], args: { requestId: string }) => {
    calls.push(getFunctionName(fn) + ":" + args.requestId + ":" + storage.has(key));
    throw new Error("lost response");
  });
  storage.set("@gettit/web-wallet-checkout/v1/a", "checkout");
  await render("a", true, 2);
  await act(async () => {
    await Promise.all([submit(views[0]), submit(views[0]), submit(views[1])]);
  });
  assert.equal(locks(), 2);
  const raw = storage.get(key)!;
  const { requestId, kind } = JSON.parse(raw);
  assert.deepEqual(JSON.parse(raw), {
    requestId,
    kind: "top_up_collection",
    version: 1,
  });
  assert.deepEqual(calls, ["providerOperations:initiateTopUpCollection:" + requestId + ":true"]);
  assert.equal(views[1].record?.requestId, requestId);
  const proof = {
    requestId,
    kind,
    result: "found",
    application: "applied",
    accountingApplied: true,
    status: "succeeded",
    providerStatus: "successful",
  };
  for (const [patch, expected] of [
    [
      { status: "attempted", application: "pending", accountingApplied: false, providerStatus: "pending" },
      "pending",
    ],
    [{ requestId: "other" }, "review"],
    [{ kind: "checkout_collection" }, "review"],
    [{ reviewNeeded: true }, "review"],
    [{ accountingApplied: false }, "pending"],
    [{ application: "pending" }, "pending"],
    [{ providerStatus: "pending" }, "review"],
    [{ status: "unknown", application: "pending", providerStatus: null }, "unknown"],
    [{ status: "failed", providerStatus: "failed" }, "failed"],
    [{}, "completed"],
  ] as const) {
    await deliver(client, statusName, { ...proof, ...patch });
    assert.equal(views[0].state, expected);
    await render("b", false);
    assert.equal(views[0].record, null);
    await act(async () => {
      await submit(views[0]);
    });
    await render("a", false);
    assert.equal(views[0].state, expected);
  }
  await act(async () => {
    await views[0].check();
  });
  assert.deepEqual(calls.slice(1), ["paymentReconciliation:refresh:" + requestId + ":true"]);
  storage.set(key, raw + " ");
  await act(async () => {
    await views[0].dismiss();
  });
  assert.equal(storage.get(key), raw + " ");
});

test("registered top-up refuses before writing or posting, then permits a fresh request", async (t) => {
  const { render, views, storage, action } = setup(t);
  const db = createDb({
    users: [{ _id: "users|a", clerkId: "a", role: "user", isBanned: false }],
    wallets: [{ _id: "wallets|a", userId: "users|a", isActive: true }],
    appConfig: [{ _id: "appConfig|1", key: "singleton", paymentsEnabled: false }],
  });
  const ctx = createFakeActionCtx({
    db,
    subject: "a",
    modules: { providerOperations },
  });
  let posts = 0;
  const initiate = providerOperations.createTopUpAction({
    env: () => ({ LENCO_API_KEY: "synthetic-fixture" }),
    fetchImpl: async () => {
      posts++;
      throw new Error("offline");
    },
  });
  action((_: unknown, args: object) => invokeFakeFunction(initiate, ctx, args));
  await render();
  for (const frozen of [false, true]) {
    db.tables.appConfig[0].paymentsEnabled = frozen;
    db.tables.wallets[0].isFrozen = frozen;
    const before = structuredClone(db.tables);
    await act(async () => {
      await submit(views[0]);
    });
    assert.match(views[0].error, frozen ? /frozen/ : /temporarily unavailable/);
    assert.deepEqual(db.tables, before);
    assert.equal(posts, 0);
    assert.equal(storage.size, 0);
  }
  db.tables.wallets[0].isFrozen = false;
  await act(async () => {
    await submit(views[0]);
  });
  assert.equal(posts, 1);
  assert.equal(db.tables.paymentOperations[0].amountCents, 129);
  const requestId = views[0].record?.requestId;
  const status = await invokeFakeFunction(paymentReconciliation.getStatus, createCtx(db, "a"), { requestId });
  assert.ok(status && typeof status === "object" && "result" in status && status.result === "found");
});

test("late unknown error stays held without crossing accounts or allowing a second attempt", async (t) => {
  const { render, views, storage, action } = setup(t);
  let reject!: (error: unknown) => void;
  action(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  await render();
  let sent: Promise<void> | undefined;
  await act(async () => {
    sent = submit(views[0]);
  });
  await render("b");
  await act(async () => {
    reject(new ConvexError({ code: "review_needed" }));
    await sent;
  });
  assert.equal(views[0].record, null);
  assert.equal(views[0].error, "");
  assert.ok(storage.has(key));
  await render();
  await act(async () => {
    await views[0].dismiss();
  });
  assert.ok(storage.has(key));
});

test("a queued request cannot send after switch or payment suspension", async (t) => {
  const { render, views, storage, action } = setup(t);
  let sends = 0;
  action(() => {
    sends++;
  });
  for (const next of ["b", "a"]) {
    await render("a");
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const wait = navigator.locks.request(key, () => gate);
    let sent: Promise<void> | undefined;
    await act(async () => {
      sent = submit(views[0]);
    });
    await render(next, false);
    await act(async () => {
      release();
      await wait;
      await sent;
    });
    assert.equal(sends, 0);
    assert.equal(storage.size, 0);
  }
});
