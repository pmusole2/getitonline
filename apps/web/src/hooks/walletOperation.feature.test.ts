import test from "node:test";
import assert from "node:assert/strict";
import React, { act, createElement, useLayoutEffect } from "react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { createFakeConvexClient, mountUnderConvex, deliver } from "../../../../tests/support/realReactRender";
import { createFakeActionCtx, invokeFakeFunction } from "../../../../tests/support/convexFakeActionCtx";
import { createDb, createCtx } from "../../../../tests/support/convexFakeDb";
import * as providerOperations from "../../../../convex/providerOperations";
import * as paymentReconciliation from "../../../../convex/paymentReconciliation";
import { resolved, type Destination } from "./useWalletDestinations";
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
function setup(t: test.TestContext, current = () => true) {
  const storage = new Map<string, string>();
  const client = createFakeConvexClient();
  Object.assign(client.client, { query: async () => [] });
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
    const op = useWalletOperation(owner, enabled, 129, current);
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
    [{ status: "attempted" }, "review"],
    [{ status: "failed", providerStatus: "pending" }, "review"],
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

test("a withdrawal-only refusal cannot release a top-up", async (t) => {
  const { render, views, storage, action } = setup(t);
  action(async () => { throw new ConvexError({ code: "wallet_missing" }); });
  await render();
  await act(async () => { await submit(views[0]); });
  assert.ok(storage.has(key));
  assert.ok(views[0].record);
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

function withdrawalFixture(t: test.TestContext, current = () => true) {
  const h = setup(t, current);
  const db = createDb({
    users: [{ _id: "users|a", clerkId: "a", role: "user", isBanned: false }],
    wallets: [{ _id: "wallets|a", userId: "users|a", isActive: true, balance: 1.29, totalWithdrawn: 0 }],
    appConfig: [{ _id: "appConfig|1", key: "singleton", paymentsEnabled: true }],
    paymentAccounts: [
      {
        _id: "paymentAccounts|1",
        userId: "users|a",
        type: "mobile_money",
        mobileMoneyProvider: "mtn",
        mobileNumber: phone,
        isVerified: true,
        providerResolvedAt: 1,
      },
    ],
  });
  const ctx = createFakeActionCtx({ db, subject: "a", modules: { providerOperations } });
  const list = () => invokeFakeFunction(providerOperations.listPaymentAccounts, createCtx(db, "a"), {});
  Object.assign(h.client.client, { query: list });
  const calls: object[] = [];
  let posts = 0;
  const initiate = providerOperations.createWithdrawalAction({
    env: () => ({ LENCO_API_KEY: "synthetic-fixture", LENCO_ACCOUNT_ID: "11111111-2222-3333-4444-555555555555" }),
    fetchImpl: async () => {
      posts++;
      throw new Error("offline");
    },
  });
  h.action((fn: Parameters<typeof getFunctionName>[0], args: object) => {
    calls.push({ name: getFunctionName(fn), args, held: h.storage.has(key) });
    return invokeFakeFunction(initiate, ctx, args);
  });
  const row = () => h.views[0].destinations.accounts![0];
  const send = async (account = row(), cents = 129) => {
    await act(async () => {
      await h.views[0].withdraw(cents, account);
    });
  };
  return { ...h, ctx, initiate, db, calls, posts: () => posts, row, send, list };
}

test("withdrawal owns the shared lock and recovers with payments off, failure requires reversal proof", async (t) => {
  const { views, render, storage, client, db, calls, posts, row, send, locks } = withdrawalFixture(t);
  await render("a", true, 2);
  for (const n of [0, 1.5, 130]) await send(row(), n);
  assert.equal(locks(), 0);
  const approved = row();
  await act(async () => {
    await Promise.all([views[0].withdraw(129, approved), views[0].withdraw(129, approved), submit(views[1])]);
  });
  assert.equal(locks(), 2);
  const { requestId, kind } = JSON.parse(storage.get(key)!);
  assert.deepEqual(JSON.parse(storage.get(key)!), { version: 1, requestId, kind: "withdrawal_transfer" });
  assert.deepEqual(calls, [
    {
      name: "providerOperations:initiateWithdrawal",
      held: true,
      args: {
        requestId,
        amountCents: 129,
        paymentAccountId: approved.accountId,
        expectedDestinationKey: approved.destinationKey,
      },
    },
  ]);
  assert.equal(posts(), 1);
  assert.equal(db.tables.wallets[0].balance, 0);
  await render("b", false);
  await render("a", false);
  assert.equal(views[0].record?.requestId, requestId);
  const proof = {
    kind,
    requestId,
    result: "found",
    status: "failed",
    providerStatus: "failed",
    application: "applied",
    accountingApplied: true,
  };
  for (const patch of [
    { accountingApplied: false },
    { application: "pending" },
    { providerStatus: "pending" },
    { status: "attempted" },
    { reviewNeeded: true },
  ]) {
    await deliver(client, statusName, { ...proof, ...patch });
    assert.notEqual(views[0].state, "failed");
  }
  assert.equal(views[0].feeCents, null);
  await deliver(client, statusName, { ...proof, feeCents: 17, requestId: "other" });
  assert.equal(views[0].feeCents, null);
  await deliver(client, statusName, { ...proof, feeCents: 17, kind: "top_up_collection" });
  assert.equal(views[0].feeCents, null);
  await deliver(client, statusName, { ...proof, feeCents: 17 });
  assert.equal(views[0].feeCents, 17);
  assert.equal(views[0].state, "failed");
  await act(async () => {
    await views[0].dismiss();
  });
  await send();
  assert.equal(storage.size, 0);
  assert.equal(calls.length, 1);
});

test("rejects missing, re-resolved, replaced and fallback destinations before writing", async (t) => {
  const { db, render, views, send, row, calls, storage } = withdrawalFixture(t);
  await render();
  const original = db.tables.paymentAccounts[0];
  for (const patch of [
    { providerResolvedAt: 2 },
    { mobileNumber: "0960000001" },
    { userId: "users|other" },
    { mobileMoneyProvider: "other" },
  ]) {
    const approved = row();
    db.tables.paymentAccounts[0] = { ...original, ...patch };
    await send(approved);
    if (patch.mobileMoneyProvider) {
      assert.equal(resolved(row()), false);
      await send();
    }
    db.tables.paymentAccounts[0] = original;
    await act(async () => {
      await views[0].destinations.retry();
    });
    await send(approved);
  }
  for (const patch of [
    { providerResolvedAt: null },
    { isVerified: false },
    { accountName: " " },
    { destinationKey: "" },
  ]) {
    assert.equal(resolved({ ...row(), ...patch }), false);
  }
  assert.equal(storage.size, 0);
  assert.equal(calls.length, 0);
});

test("registered withdrawal denials leave tables untouched and require fresh approval", async (t) => {
  const { db, render, views, storage, send, row, calls, posts, list, client } = withdrawalFixture(t);
  await render();
  const base = structuredClone(db.tables);
  const wallet = (patch: object) => () => Object.assign(db.tables.wallets[0], patch);
  const account = (patch: object) => () => Object.assign(db.tables.paymentAccounts[0], patch);
  for (const [change, expected] of [
    [() => db.tables.wallets.pop(), /Create/],
    [() => db.tables.wallets.push({ ...db.tables.wallets[0], _id: "wallets|2" }), /review/],
    [wallet({ balance: 1.28 }), /low/],
    [wallet({ totalWithdrawn: 0.001 }), /review/],
    [wallet({ isFrozen: true }), /frozen/],
    [wallet({ isActive: false }), /inactive/],
    [() => Object.assign(db.tables.appConfig[0], { paymentsEnabled: false }), /unavailable/],
    [account({ userId: "users|other" }), /saved/],
    [account({ isVerified: false }), /saved/],
    [account({ mobileNumber: "0960000001" }), /changed/],
  ] as const) {
    const approved = row();
    const snapshot = await list();
    Object.assign(client.client, { query: async () => snapshot });
    change();
    const before = structuredClone(db.tables);
    const count = calls.length;
    await send(approved);
    assert.match(views[0].error, expected);
    assert.deepEqual(db.tables, before);
    assert.equal(storage.size, 0);
    assert.equal(posts(), 0);
    await send(approved);
    assert.equal(calls.length, count + 1);
    Object.assign(db.tables, structuredClone(base));
  }
});

test("live identity changes before lock grant block both actions even before React unmount", async (t) => {
  let active = true;
  const { views, render, calls, storage, row } = withdrawalFixture(t, () => active);
  await render();
  for (const start of [() => submit(views[0]), () => views[0].withdraw(1, row())]) {
    await act(async () => {
      const work = start();
      active = false;
      await work;
      active = true;
    });
  }
  assert.equal(calls.length, 0);
  assert.equal(storage.size, 0);
});

test("late denial releases only original storage and unproven withdrawal errors stay held", async (t) => {
  // React silently ignores writes after unmount. Observe setter calls directly.
  const useState = React.useState;
  let writes = 0;
  t.mock.method(React, "useState", (initial: unknown) => {
    const [value, set] = useState(initial);
    return [
      value,
      (next: unknown) => {
        writes++;
        set(next);
      },
    ];
  });
  const { render, views, storage, action, row, send } = withdrawalFixture(t);
  let reject!: (e: unknown) => void;
  action(
    () =>
      new Promise((_, fail) => {
        reject = fail;
      }),
  );
  await render();
  let sent: Promise<void> | undefined;
  await act(async () => {
    sent = views[0].withdraw(1, row());
  });
  await render("b");
  assert.ok(writes > 0);
  writes = 0;
  await act(async () => {
    reject(new ConvexError({ code: "wallet_missing" }));
    await sent;
  });
  assert.equal(writes, 0);
  assert.equal(storage.size, 0);
  assert.equal(views[0].error, "");
  await render();
  action(() => {
    throw new ConvexError({ code: "conflicting_reuse" });
  });
  await send();
  assert.ok(storage.has(key));
});

test("uncertain registration blocks repeats until saved accounts reload, late list cannot cross owners", async (t) => {
  const { views, render, action, client, row } = withdrawalFixture(t);
  await render();
  const old = row();
  let calls = 0;
  action(() => {
    calls++;
    throw new Error("lost");
  });
  const add = () => views[0].destinations.register({ type: "mobile_money", phone, operator: "mtn" });
  let finish!: (list: Destination[]) => void;
  Object.assign(client.client, {
    query: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  let saving: Promise<void> | undefined;
  await act(async () => {
    saving = add();
  });
  assert.equal(views[0].destinations.accounts, undefined);
  await act(async () => {
    await add();
  });
  assert.equal(calls, 1);
  Object.assign(client.client, { query: async () => [] });
  await render("b");
  await act(async () => {
    finish([old]);
    await saving;
  });
  assert.deepEqual(views[0].destinations.accounts, []);
  assert.equal(views[0].destinations.notice, "");
});

test("invalid request, amount, destination and missing configuration stop before claim", async (t) => {
  const { db, ctx, initiate, render, action, send, storage, views, posts } = withdrawalFixture(t);
  await render();
  for (const patch of [
    { requestId: "!" },
    { amountCents: 0 },
    { expectedDestinationKey: " " },
    null,
    { invalidDestination: true },
  ]) {
    const handler = patch ? initiate : providerOperations.createWithdrawalAction({ env: () => ({}) });
    action(async (_: unknown, args: object) => {
      if (patch?.invalidDestination) db.tables.paymentAccounts[0].mobileNumber = "bad";
      try {
        return await invokeFakeFunction(handler, ctx, patch?.invalidDestination ? args : { ...args, ...patch });
      } finally {
        db.tables.paymentAccounts[0].mobileNumber = phone;
      }
    });
    const before = structuredClone(db.tables);
    await send();
    assert.match(views[0].error, /Check|unavailable/);
    assert.deepEqual(db.tables, before);
    assert.equal(storage.size, 0);
    assert.equal(posts(), 0);
  }
});

test("directory and verified bank registration work while payments are disabled", async (t) => {
  const { db, ctx, render, views, action } = withdrawalFixture(t);
  db.tables.appConfig[0].paymentsEnabled = false;
  const bank = { id: "bank-1", name: "Test Bank", country: "zm" };
  const destination = { type: "bank_account" as const, bankId: bank.id, accountNumber: "0012345" };
  const deps = {
    env: () => ({ LENCO_API_KEY: "synthetic-fixture" }),
    fetchImpl: async (url: string) =>
      new Response(
        JSON.stringify({
          status: true,
          data: url.includes("/banks?")
            ? [bank]
            : {
                type: "bank-account",
                bank,
                accountNumber: destination.accountNumber,
                accountName: "Fixture",
              },
        }),
      ),
  };
  let calls = 0;
  action((fn: Parameters<typeof getFunctionName>[0], args: object) => {
    calls++;
    return invokeFakeFunction(
      getFunctionName(fn) === "providerOperations:listBanks"
        ? providerOperations.createListBanksAction(deps)
        : providerOperations.createRegisterAccountAction(deps),
      ctx,
      args,
    );
  });
  await render("a", false);
  const dest = () => views[0].destinations;
  await act(async () => {
    await dest().register(destination);
  });
  assert.equal(calls, 0);
  await act(async () => {
    await dest().loadBanks();
  });
  assert.deepEqual(dest().banks, [bank]);
  await act(async () => {
    await dest().register(destination);
  });
  const saved = dest().accounts!.find((a) => a.type === "bank_account")!;
  assert.ok(resolved(saved));
  assert.equal(saved.accountName, "Fixture");
  assert.equal(saved.accountNumber, destination.accountNumber);
  assert.equal(calls, 2);
});

test("banned accounts cannot list, register, look up banks or initiate withdrawals", async (t) => {
  const { ctx, db, list, initiate, posts } = withdrawalFixture(t);
  db.tables.users[0].isBanned = true;
  const before = structuredClone(db.tables);
  const deps = {
    env: () => ({ LENCO_API_KEY: "synthetic-fixture" }),
    fetchImpl: async () => {
      throw new Error("unexpected provider call");
    },
  };
  await assert.rejects(list, /banned/);
  await assert.rejects(invokeFakeFunction(providerOperations.createListBanksAction(deps), ctx, {}), /banned/);
  await assert.rejects(
    invokeFakeFunction(providerOperations.createRegisterAccountAction(deps), ctx, {
      destination: { type: "mobile_money", operator: "mtn", phone },
    }),
    /banned/,
  );
  await assert.rejects(
    invokeFakeFunction(initiate, ctx, {
      requestId: "offline",
      paymentAccountId: "paymentAccounts|1",
      expectedDestinationKey: "test",
      amountCents: 1,
    }),
    /banned/,
  );
  assert.deepEqual(db.tables, before);
  assert.equal(posts(), 0);
});

test("switching account discards late bank and registration results before any follow-up read", async (t) => {
  const { views, render, client, action } = withdrawalFixture(t);
  for (const banks of [true, false]) {
    await render();
    let finish!: (value: unknown) => void;
    action(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    let pending: Promise<void> | undefined;
    await act(async () => {
      const dest = views[0].destinations;
      pending = banks ? dest.loadBanks() : dest.register({ type: "mobile_money", phone, operator: "mtn" });
    });
    let reads = 0;
    Object.assign(client.client, {
      query: async () => {
        reads++;
        return [];
      },
    });
    await render("b");
    await act(async () => {
      finish({ banks: [{ id: "bank" }] });
      await pending;
    });
    assert.equal(reads, 1);
    assert.equal(views[0].destinations.banks, undefined);
    assert.equal(views[0].destinations.notice, "");
  }
});

test("destination refusal distinguishes invalid details, possible outages and unavailable verification", async (t) => {
  const { views, render, action } = withdrawalFixture(t);
  await render();
  for (const [code, expected] of [
    ["resolution_failed", /provider.*unavailable.*number and network/i],
    ["invalid_destination", /number and network/i],
    ["not_started", /verification is temporarily unavailable/i],
    ["unknown", /check the saved list/i],
  ] as const) {
    action(() => { throw new ConvexError({ code }); });
    await act(async () => {
      await views[0].destinations.register({ type: "mobile_money", phone, operator: "mtn" });
    });
    assert.match(views[0].destinations.notice, expected);
    if (code === "invalid_destination") assert.doesNotMatch(views[0].destinations.notice, /provider/i);
    if (code === "resolution_failed") {
      await act(async () => {
        await views[0].destinations.register({ type: "bank_account", bankId: "bank", accountNumber: "0012345" });
      });
      assert.match(views[0].destinations.notice, /provider.*unavailable.*bank and account number/i);
    }
  }
});
