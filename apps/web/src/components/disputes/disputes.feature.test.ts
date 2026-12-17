import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  findNodes,
  pressButton,
  textOf,
  withFallback,
} from "../../../../../tests/support/componentHarness";

import * as shared from "../../../../../packages/shared/src/index";
import * as disputes from "../../../../../convex/disputes";
import { createCtx, createDb, handlerOf } from "../../../../../tests/support/convexFakeDb";

function setup(create = false, staff = false, ai?: object) {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const controls = createControls();
  controls.params = { id: "case" };
  controls.auth = staff ? { _id: "mod", clerkId: "mod", role: "moderator" } : { _id: "buyer", role: "user" };
  const dispute = {
    _id: "case",
    buyerId: "buyer",
    sellerId: "seller",
    orderId: "order",
    escrowId: "escrow",
    escrow: { grossAmount: 12.34, status: "disputed" },
    title: "Private case",
    status: "open",
    category: "other",
    createdAt: 1,
  };
  controls.queries = {
    "disputes.getDispute": dispute,
    "messages.getMessages": [],
    "orders.getOrder": { _id: "order", buyerId: "buyer", status: "shipped", items: [] },
    "disputes.getDisputeByOrder": null,
    "escrow.getEscrowByOrder": { _id: "escrow", orderId: "order", status: "held" },
  };
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    packages: {
      "@gettitonline/shared": withFallback({ ...shared }),
      "@clerk/nextjs": withFallback({ useAuth: () => ({ userId: controls.auth._id }) }),
    },
    files: {
      ...(ai && { [resolve(src, "hooks/useAiActions.ts")]: { useDisputeActions: () => ai } }),
      [resolve(src, "hooks/useAccountAccess.ts")]: {
        useAccountAccess: () => ({ status: "ready", user: controls.auth }),
      },
      ...Object.fromEntries(
        ["button", "input", "textarea", "badge", "alert-dialog", "dialog"].map((name) => [
          resolve(src, "components/ui/" + name + ".tsx"),
          withFallback({}),
        ]),
      ),
    },
  });
  const page = harness.load(
    resolve(src, staff ? "app/(admin)/admin/disputes/[id]/page.tsx" : "app/(main)/disputes/[id]/page.tsx"),
  ).default;
  const form = harness.load(resolve(src, "components/disputes/CreateDispute.tsx")).CreateDispute;
  const render = () =>
    create ? harness.render(form, { buyerId: "buyer", orderId: "order" }).tree : harness.render(page).tree;
  function change(index: number, value: string) {
    const input = findNodes(render(), (n) => typeof n.props.onChange === "function")[index];
    assert.equal(typeof input.props.onChange, "function");
    Reflect.apply(input.props.onChange as CallableFunction, undefined, [{ target: { value } }]);
  }
  function twice() {
    const submit = findNodes(render(), (n) => n.name === "form")[0].props.onSubmit;
    assert.ok(typeof submit === "function");
    submit({ preventDefault() {} });
    submit({ preventDefault() {} });
  }
  const decision = harness.load(resolve(src, "components/disputes/StaffDecision.tsx")).refundDecision as (
    type: string,
    gross: number,
    text: string,
  ) => unknown;
  const list = () =>
    harness.render(
      harness.load(
        resolve(src, staff ? "app/(admin)/admin/disputes/page.tsx" : "app/(main)/disputes/page.tsx"),
      ).default,
    ).tree;
  return { controls, render, list, change, twice, dispute, decision, settle: harness.settle };
}

test("create trims fields, submits once and navigates to the case", async () => {
  const { controls, change, twice, settle } = setup(true);
  controls.mutations["disputes.createDispute"] = async () => "case";
  change(1, " Title ");
  change(2, " Details ");
  twice();
  await settle();
  assert.deepEqual(
    controls.calls.map((c) => c.name),
    ["mutation:disputes.createDispute", "router.replace"],
  );
  assert.deepEqual(controls.calls[0].args, [
    { orderId: "order", category: "not_received", title: "Title", description: "Details", evidence: [] },
  ]);
});

test("one buyer decision, accounting review never claims release", async () => {
  const { controls, render, settle, dispute } = setup();
  controls.mutations["disputes.buyerResolveDispute"] = async () => ({
    ...dispute,
    accountingOutcome: "review",
  });
  assert.ok(pressButton(render(), "Withdraw dispute", "onClick"));
  const dialog = render();
  assert.match(textOf(dialog), /release of your payment/);
  assert.match(textOf(dialog), /completes the order/);
  for (let i = 0; i < 2; i++) assert.ok(pressButton(dialog, "Confirm decision", "onClick"));
  await settle();
  assert.deepEqual(
    controls.calls.map((c) => c.name),
    ["mutation:disputes.buyerResolveDispute"],
  );
  controls.queries["disputes.getDispute"] = { ...dispute, status: "moderator_review", moderatorId: "mod" };
  assert.match(textOf(render()), /Accounting needs review/);
  assert.doesNotMatch(textOf(render()), /Payment released/);
});

test("stale confirmations expire, chat retries retain text, account switches hide cached data", async () => {
  const { controls, render, settle, dispute, change, twice } = setup();
  assert.ok(pressButton(render(), "I received the item", "onClick"));
  const old = render();
  dispute.status = "in_discussion";
  render();
  assert.ok(pressButton(old, "Confirm decision", "onClick"));
  controls.mutations["messages.sendMessage"] = async () => {
    throw Error("offline");
  };
  change(0, "Private draft");
  twice();
  await settle();
  assert.deepEqual(
    controls.calls.map((c) => c.name),
    ["mutation:messages.sendMessage"],
  );
  assert.ok(findNodes(render(), (n) => n.props.value === "Private draft").length);
  controls.auth = { _id: "other", role: "user" };
  assert.doesNotMatch(textOf(render()), /Private case|Conversation/);
  controls.auth = { _id: "seller", role: "user" };
  assert.equal(findNodes(render(), (n) => n.props.value === "Private draft").length, 0);
  assert.doesNotMatch(textOf(render()), /Resolve dispute/);
  assert.ok(controls.queryCalls.every((c) => !c.name.startsWith("ai")));
});

for (const status of ["open", "moderator_review"]) {
  test(`refund agreement from ${status} survives the live update and cannot be replayed`, async () => {
    const { controls, render, settle, dispute } = setup();
    dispute.status = status;
    controls.mutations["disputes.buyerResolveDispute"] = async () => {
      const updated = { ...dispute, status: "in_discussion" };
      controls.queries["disputes.getDispute"] = updated;
      render();
      return updated;
    };
    assert.ok(pressButton(render(), "We agreed on a refund", "onClick"));
    const dialog = render();
    assert.ok(pressButton(dialog, "Confirm decision", "onClick"));
    await settle();
    assert.match(textOf(render()), /No refund is confirmed yet/);
    assert.ok(pressButton(dialog, "Confirm decision", "onClick"));
    assert.equal(controls.calls.length, 1);
  });
}

test("a moderator change alone retires a pending release", () => {
  const { controls, render, dispute } = setup();
  dispute.status = "moderator_review";
  assert.ok(pressButton(render(), "Withdraw dispute", "onClick"));
  const dialog = render();
  controls.queries["disputes.getDispute"] = { ...dispute, moderatorId: "mod" };
  render();
  assert.match(textOf(render()), /Confirmation closed because the case changed/);
  assert.ok(pressButton(dialog, "Confirm decision", "onClick"));
  assert.equal(controls.calls.length, 0);
});

test("catalog managers cannot use staff handlers with a supplied moderator id", async () => {
  const db = createDb({
    users: [{ _id: "users|catalog", clerkId: "catalog", role: "catalog_manager", isBanned: false }],
  });
  const ctx = createCtx(db, "catalog");
  for (const fn of [
    disputes.getOpenDisputes,
    disputes.getModeratorDisputes,
    disputes.assignModerator,
    disputes.resolveDispute,
  ]) {
    await assert.rejects(
      async () => handlerOf(fn)(ctx, { moderatorId: "users|mod", disputeId: "missing" }),
      /Unauthorized|Forbidden|FORBIDDEN/,
    );
  }
  const { controls, render, list } = setup(false, true);
  controls.auth = { _id: "catalog", role: "catalog_manager" };
  assert.match(textOf(render()), /Staff only/);
  assert.match(textOf(list()), /Staff only/);
  assert.equal(controls.queryCalls.length, 0);
});

test("partial refunds preserve cents up to and including gross, full and no refund omit amount", () => {
  const { decision } = setup(false, true);
  for (const input of ["0", "-1", "0.001", "1e1", "12.35", "NaN", ""]) {
    assert.equal(decision("partial_refund", 12.34, input), null);
  }
  assert.equal(decision("partial_refund", 90071992547409.9, "90071992547409.87"), null);
  for (const [type, amount] of [
    ["partial_refund", "12.34"],
    ["full_refund", "12.34"],
    ["no_refund", "0.00"],
  ]) {
    assert.deepEqual(decision(type, 12.34, "12.34"), {
      label: type.replace("_", " ").replace(/^./, (c) => c.toUpperCase()) + " · ZMW " + amount,
      args: { resolutionType: type, ...(type === "partial_refund" ? { refundAmount: 12.34 } : {}) },
    });
  }
});

function confirmation() {
  const fixture = setup(false, true);
  const { change, render } = fixture;
  change(1, "");
  change(3, "0.29");
  change(4, "Reviewed");
  assert.ok(pressButton(render(), "Review decision", "onClick"));
  const dialog = render();
  assert.match(textOf(dialog), /Partial refund · ZMW 0.29/);
  return { ...fixture, confirm: () => assert.ok(pressButton(dialog, "Confirm resolution", "onClick")) };
}

for (const accountingOutcome of ["review", "applied"]) {
  test("one confirmed decision retains " + accountingOutcome + " across live update", async () => {
    const { controls, confirm, settle, render, dispute } = confirmation();
    controls.mutations["disputes.resolveDispute"] = async () => {
      const updated =
        accountingOutcome === "review"
          ? { ...dispute, status: "moderator_review" }
          : { ...dispute, status: "resolved", resolution: { type: "partial_refund", notes: "Reviewed" } };
      controls.queries["disputes.getDispute"] = updated;
      render();
      return { ...updated, accountingOutcome };
    };
    confirm();
    confirm();
    await settle();
    assert.deepEqual(
      controls.calls.filter((c) => c.name.startsWith("mutation")).map((c) => c.args),
      [
        [
          {
            disputeId: "case",
            resolutionType: "partial_refund",
            refundAmount: 0.29,
            notes: "Reviewed",
          },
        ],
      ],
    );
    assert.match(
      textOf(render()),
      accountingOutcome === "review" ? /Not resolved, held for review/ : /Dispute resolved\. Partial refund/,
    );
  });
}

test("retired decisions and changes discovered at confirmation never submit", async () => {
  for (const live of [true, false]) {
    const { controls, confirm, settle, render, dispute } = confirmation();
    controls.queries["disputes.getDispute"] = { ...dispute, moderatorId: "other" };
    if (live) {
      render();
      assert.match(textOf(render()), /Confirmation closed/);
      assert.equal(findNodes(render(), (n) => n.props.value === "Reviewed").length, 0);
    }
    confirm();
    await settle();
    assert.ok(!controls.calls.some((c) => c.name.startsWith("mutation")));
  }
});

test("unknown resolution requires reloading the case", async () => {
  const { controls, confirm, settle, render } = confirmation();
  controls.mutations["disputes.resolveDispute"] = async () => {
    throw Error();
  };
  confirm();
  await settle();
  assert.match(textOf(render()), /Reload live case/);
  assert.doesNotMatch(textOf(render()), /Review decision/);
});

for (const switchAccount of [true, false]) {
  test(
    "consent precedes suggestions and late replies retire on " +
      (switchAccount ? "account" : "case") +
      " switch",
    async () => {
      const { controls, settle, render, dispute } = setup();
      let finish!: (reply: unknown) => void;
      controls.actions["aiDisputes.suggestResponses"] = () =>
        new Promise((resolve) => {
          finish = resolve;
        });
      assert.ok(pressButton(render(), "Suggest replies", "onClick"));
      await settle();
      assert.equal(controls.calls.length, 0);
      assert.ok(pressButton(render(), "Allow", "onClick"));
      await settle();
      assert.equal(controls.calls[0].name, "action:aiDisputes.suggestResponses");
      if (switchAccount) controls.auth = { _id: "seller", role: "user" };
      else {
        controls.params = { id: "other" };
        controls.queries["disputes.getDispute"] = { ...dispute, _id: "other" };
      }
      render();
      finish({ ok: true, source: "ai", suggestions: ["Old advice"] });
      await settle();
      assert.doesNotMatch(textOf(render()), /Old advice/);
    },
  );
}

test("moderators can filter assignments and open vendor returns without requesting admin stats", () => {
  const { controls, list, dispute } = setup(false, true);
  controls.queries["disputes.getOpenDisputes"] = [dispute, { ...dispute, _id: "other", title: "Other" }];
  controls.queries["disputes.getModeratorDisputes"] = [dispute];
  assert.ok(pressButton(list(), "Assigned to me", "onClick"));
  assert.doesNotMatch(textOf(list()), /Other/);
  assert.ok(controls.queryCalls.some((q) => q.name === "disputes.getDisputeStats" && q.args === "skip"));
  assert.ok(pressButton(list(), "Return requests", "onClick"));
  controls.queries["delivery.getReturnRequests"] = [
    {
      _id: "return",
      sellerId: "suspended",
      orderId: "order",
      reason: "defective",
      requestedItems: [],
      status: "requested",
    },
  ];
  assert.match(textOf(list()), /Approve/);
});

test("catalog seller query waits for the company identity", () => {
  const { controls, list } = setup();
  controls.auth = { _id: "manager", role: "catalog_manager" };
  const sales = () => {
    list();
    return controls.queryCalls.find((q) => q.name === "disputes.getSellerDisputes")?.args;
  };
  assert.equal(sales(), "skip");
  controls.queries["platform.getStorefront"] = { companySellerUserId: "company" };
  assert.deepEqual(sales(), { sellerId: "company" });
});

test("choosing a suggested reply fills the composer without sending it", async () => {
  const { controls, render, settle } = setup();
  controls.actions["aiDisputes.suggestResponses"] = async () => ({
    ok: true,
    source: "ai",
    suggestions: ["Suggested reply"],
  });
  assert.ok(pressButton(render(), "Suggest replies", "onClick"));
  await settle();
  assert.ok(pressButton(render(), "Allow", "onClick"));
  await settle();
  assert.ok(pressButton(render(), "Suggested reply", "onClick"));
  assert.equal(findNodes(render(), (n) => n.props.value === "Suggested reply").length, 1);
  assert.deepEqual(
    controls.calls.map((c) => c.name),
    ["action:aiDisputes.suggestResponses"],
  );
});

test("a matching resolution without applied accounting cannot claim success", async () => {
  const { controls, confirm, render, settle, dispute } = confirmation();
  controls.mutations["disputes.resolveDispute"] = async () => ({
    ...dispute, status: "resolved", resolution: { type: "partial_refund" },
  });
  confirm();
  await settle();
  assert.match(textOf(render()), /Resolution unconfirmed/);
});

test("switching decision type preserves the reviewer's notes", () => {
  const { change, render } = setup(false, true);
  change(0, "");
  change(3, "Keep this");
  change(2, "");
  assert.equal(findNodes(render(), (n) => n.props.value === "Keep this").length, 1);
});

test("Pinkie checks the subject again even when the transport returns advice", async () => {
  let current = true;
  const { render, settle } = setup(false, false, {
    subject: "account:buyer",
    isCurrent: () => current,
    suggest: async () => {
      current = false;
      return { suggestions: ["Retired advice"] };
    },
  });
  assert.ok(pressButton(render(), "Suggest replies", "onClick"));
  await settle();
  assert.ok(pressButton(render(), "Allow", "onClick"));
  await settle();
  assert.equal(current, false);
  assert.doesNotMatch(textOf(render()), /Retired advice/);
});

test("saved advisory analysis appears only in staff review", () => {
  for (const staff of [true, false]) {
    const { render, dispute } = setup(false, staff);
    Object.assign(dispute, { status: "resolved", aiSummary: "Saved summary", aiSuggestions: ["Saved suggestion"] });
    const content = textOf(render());
    for (const text of ["Saved Pinkie analysis", "Advisory only", "Saved summary", "Saved suggestion"])
      assert.equal(content.includes(text), staff, text);
  }
});

test("an unedited Pinkie draft is cleared when the decision changes", async () => {
  const { render, change, settle } = setup(false, true, {
    subject: "account:mod", isCurrent: () => true, draft: async () => ({ message: "No refund draft" }),
  });
  change(0, "");
  assert.ok(pressButton(render(), "Draft with Pinkie", "onClick"));
  await settle();
  assert.ok(pressButton(findNodes(render(), (n) => n.name === "fieldset"), "Allow", "onClick"));
  await settle();
  assert.ok(pressButton(render(), "Use as notes", "onClick"));
  const inserted = () => findNodes(render(), (n) => n.props.value === "No refund draft").length;
  assert.equal(inserted(), 1);
  change(2, "");
  assert.equal(inserted(), 0);
});

test("staff parties see their own case link instead of review tools", () => {
  const { render, dispute, change } = setup(false, true);
  change(0, "");
  for (const buyerId of ["buyer", "mod"]) {
    Object.assign(dispute, { buyerId, status: "open" });
    const tree = render();
    const text = textOf(tree);
    const party = buyerId === "mod";
    assert.equal(text.split("another staff member must decide it").length, party ? 2 : 1);
    assert.equal(findNodes(tree, (node) => node.props.href === "/disputes/case").length, party ? 1 : 0);
    for (const label of ["Assign to me", "Staff review", "Analyze with Pinkie", "Draft with Pinkie"])
      assert.equal(text.includes(label), !party, label);
    dispute.status = "resolved";
    assert.equal(textOf(render()).includes("Close resolved dispute"), !party);
  }
});
