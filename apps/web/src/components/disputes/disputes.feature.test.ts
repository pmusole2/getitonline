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

function setup(create = false) {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const controls = createControls();
  controls.params = { id: "case" };
  controls.auth = { _id: "buyer", role: "user" };
  const dispute = {
    _id: "case",
    buyerId: "buyer",
    sellerId: "seller",
    orderId: "order",
    escrowId: "escrow",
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
    files: {
      [resolve(src, "hooks/useAccountAccess.ts")]: {
        useAccountAccess: () => ({ status: "ready", user: controls.auth }),
      },
      ...Object.fromEntries(
        ["button", "input", "textarea", "badge", "alert-dialog"].map((name) => [
          resolve(src, "components/ui/" + name + ".tsx"),
          withFallback({}),
        ]),
      ),
    },
  });
  const page = harness.load(resolve(src, "app/(main)/disputes/[id]/page.tsx")).default;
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
  return { controls, render, change, twice, dispute, settle: harness.settle };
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
  assert.ok(pressButton(dialog, "Confirm decision", "onClick"));
  assert.equal(controls.calls.length, 0);
});
