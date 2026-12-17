import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  findNodes,
  pressButton,
  textOf,
} from "../../../../../tests/support/componentHarness";
import {
  createCtx,
  createDb,
  handlerOf,
} from "../../../../../tests/support/convexFakeDb";
import * as conversations from "../../../../../convex/conversations";

const conversation = {
  _id: "chat",
  buyerId: "buyer",
  sellerId: "seller",
  status: "active",
};
test("conversation reads reject impersonation and nonparticipants", async () => {
  const db = createDb({
    users: [{ _id: "third", clerkId: "third", isBanned: false }],
    conversations: [conversation],
  });
  const ctx = createCtx(db, "third");
  for (const fn of [
    conversations.getConversation,
    conversations.getConversationMessages,
  ]) {
    for (const viewerId of ["buyer", "third"])
      await assert.rejects(
        handlerOf(fn)(ctx, { viewerId, conversationId: "chat" }),
        /Unauthorized/,
      );
  }
  await assert.rejects(
    handlerOf(conversations.getUserConversations)(ctx, { userId: "buyer" }),
    /Unauthorized/,
  );
});

const send = "conversations.sendConversationMessage";
function setup() {
  const controls = createControls();
  controls.auth = { status: "ready", user: { _id: "buyer" } };
  controls.queries = {
    "conversations.getUserConversations": [
      { ...conversation, lastMessagePreview: "Private preview", createdAt: 1 },
    ],
    "conversations.getConversation": conversation,
    "conversations.getConversationMessages": [
      { _id: "one", senderId: "seller", content: "Private text", createdAt: 1 },
    ],
  };
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    files: {
      [src + "hooks/useAccountAccess.ts"]: {
        useAccountAccess: () => controls.auth,
      },
    },
  });
  const inbox = harness.load(src + "components/messages/Inbox.tsx").Inbox;
  const render = () => harness.render(inbox, { id: "chat" }).tree;
  const field = () =>
    findNodes(render(), (node) => node.name === "textarea")[0]?.props;
  function draft() {
    const change = field().onChange;
    assert.equal(typeof change, "function");
    if (typeof change === "function")
      change({ target: { value: "Private draft" } });
  }
  return { controls, harness, src, render, field, draft };
}

test("switching accounts clears the private list, messages and draft", () => {
  const { controls, render, field, draft } = setup();
  draft();
  assert.match(textOf(render()), /Private preview/);
  assert.match(textOf(render()), /Private text/);
  assert.equal(field().value, "Private draft");
  controls.auth.user = { _id: "seller" };
  assert.equal(field().value, "");
  const previous = controls.queries;
  controls.queries = {};
  assert.doesNotMatch(textOf(render()), /Private/);
  assert.deepEqual(
    controls.queryCalls.find(
      (call) => call.name === "conversations.getUserConversations",
    )?.args,
    { userId: "seller" },
  );
  controls.queries = previous;
  assert.equal(field().value, "");
});

test("two submits in the same turn send once and failure keeps the draft", async () => {
  const { controls, harness, render, field, draft } = setup();
  controls.mutations[send] = async () => {
    throw new Error("offline");
  };
  draft();
  const submit = findNodes(render(), (node) => node.name === "form")[0].props
    .onSubmit;
  assert.ok(typeof submit === "function");
  submit({ preventDefault() {} });
  submit({ preventDefault() {} });
  await harness.settle();
  assert.equal(
    controls.calls.filter((call) => call.name === "mutation:" + send).length,
    1,
  );
  assert.equal(field().value, "Private draft");
  assert.match(textOf(render()), /Message not sent/);
});

test("blocked conversations remove the composer and reject sends on the server", async () => {
  const { controls, field } = setup();
  const blocked = { ...conversation, status: "blocked" };
  controls.queries["conversations.getConversation"] = blocked;
  assert.equal(field(), undefined);
  const db = createDb({
    users: [{ _id: "buyer", clerkId: "buyer", isBanned: false }],
    conversations: [blocked],
  });
  await assert.rejects(
    handlerOf(conversations.sendConversationMessage)(createCtx(db, "buyer"), {
      senderId: "buyer",
      conversationId: "chat",
      content: "hello",
    }),
    /blocked/,
  );
});

test("contact seller opens the existing thread without starting another", async () => {
  const { controls, harness, src } = setup();
  controls.queries["conversations.getExistingConversation"] = conversation;
  const contact = harness.load(
    src + "components/messages/ContactSeller.tsx",
  ).ContactSeller;
  assert.ok(
    pressButton(
      harness.render(contact, { productId: "item" }).tree,
      "Contact seller",
      "onClick",
    ),
  );
  await harness.settle();
  assert.deepEqual(
    controls.calls.find((call) => call.name === "router.push")?.args,
    ["/messages/chat"],
  );
  assert.ok(
    !controls.calls.some(
      (call) => call.name === "mutation:conversations.startConversation",
    ),
  );
});
