import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as shared from "../../../../../packages/shared/src/index";
import { CHAT_LIMITS, NAVIGATE_SCREENS, capHistory } from "../../../../../convex/lib/aiChatPolicy";
import {
  createControls,
  createHarness,
  findNodes,
  pressButton,
  textOf,
  withFallback,
} from "../../../../../tests/support/componentHarness";
import { acceptAiConsent, browserStore, revokeAiConsent } from "../../hooks/aiConsentGate";
import { destination, history, messageLength, pageContext } from "./chat";

test("all server navigation targets resolve locally, search encodes data and unknown names are ignored", () => {
  const navigate = (screen: string) => destination({ type: "navigate", label: "", payload: { screen } });
  for (const name of NAVIGATE_SCREENS) assert.ok(navigate(name), name);
  assert.equal(navigate("Orders"), "/orders");
  assert.equal(navigate("Browse"), "/browse");
  for (const name of ["constructor", "//bad", "javascript:bad"]) assert.equal(navigate(name), undefined);
  assert.equal(destination({ type: "search", label: "", payload: { query: "a&b?#" } }), "/search?q=a%26b%3F%23");
  for (const path of ["/checkout", "/wallet", "/admin", "/sign-in"]) assert.equal(pageContext(path), null);
});

test("browser limits match the server and history strips action payloads", () => {
  const turns = Array.from({ length: 25 }, (_, i) => ({
    role: "assistant" as const,
    content: String(i) + "x".repeat(1300),
    actions: [],
  }));
  assert.equal(messageLength, CHAT_LIMITS.messageLength);
  assert.deepEqual(history(turns), capHistory(turns));
});

const reply = {
  ok: true,
  source: "ai",
  reply: "<b>private</b> [link](https://bad)",
  actions: [
    { type: "navigate", label: "Unsafe", payload: { screen: "https://bad" } },
    { type: "navigate", label: "Take me there", payload: { screen: "Orders" } },
  ],
};

function setup(t: TestContext) {
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const controls = createControls();
  controls.pathname = "/";
  controls.auth = { userId: "a" };
  const values = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  const original = Reflect.get(globalThis, "window");
  Reflect.set(globalThis, "window", win);
  t.after(() => {
    Reflect.set(globalThis, "window", original);
  });
  const calls: Record<string, unknown>[] = [];
  let respond = async (): Promise<unknown> => reply;
  controls.actions["ai.chat"] = async (args) => {
    calls.push(args as Record<string, unknown>);
    return respond();
  };
  const h = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    packages: {
      "@gettitonline/shared": withFallback({ ...shared }),
      "@clerk/nextjs": withFallback({ useAuth: () => controls.auth }),
    },
    files: Object.fromEntries(
      ["common/Header", "ui/button", "ai/AiConsentDialog"].map((file) => [
        resolve(src, "components/" + file + ".tsx"),
        withFallback({}),
      ]),
    ),
  });
  const panel = h.load(resolve(src, "components/ai/PinkieChat.tsx")).PinkieChat;
  const render = () => h.render(panel).tree;
  const click = (label: string) => assert.ok(pressButton(render(), label, "onClick"), label);
  const input = () => findNodes(render(), (n) => n.name === "textarea")[0].props;
  const type = (value: string) => (input().onChange as (e: unknown) => void)({ target: { value } });
  const dialog = () => findNodes(render(), (n) => n.name === "AiConsentDialog")[0].props;
  return {
    h,
    src,
    controls,
    click,
    render,
    input,
    type,
    dialog,
    calls,
    values,
    win,
    respondWith(fn: typeof respond) {
      respond = fn;
    },
  };
}

test("dispute request and gate each refuse image-only consent independently", async (t) => {
  const { h, src, controls } = setup(t);
  await acceptAiConsent(browserStore, "account:a", "image_search");
  const hooks = h.load(resolve(src, "hooks/useAiActions.ts"));
  const useActions = hooks.useDisputeActions as typeof import("../../hooks/useAiActions").useDisputeActions;
  let actions!: ReturnType<typeof useActions>;
  h.render(() => {
    actions = useActions();
    return null;
  });
  await assert.rejects(actions.suggest({ disputeId: "d" }), { code: "consent_required" });
  const help = h.load(resolve(src, "components/disputes/Pinkie.tsx")).ReplyHelp;
  const render = () => h.render(help, { disputeId: "d", draft: "test" }).tree;
  assert.ok(pressButton(render(), "Suggest replies", "onClick"));
  await h.settle();
  assert.equal(findNodes(render(), (n) => n.name === "AiConsentDialog")[0].props.open, true);
  assert.equal(controls.calls.length, 0);
});

test("decline, retry, double send, plain text, click-only navigation and withdrawal", async (t) => {
  const { h, click, type, input, dialog, calls, render, controls, values, respondWith, win } = setup(t);
  for (const feature of ["image_search", "listing_moderation"] as const)
    await acceptAiConsent(browserStore, "account:a", feature);
  click("Pinkie");
  assert.equal(calls.length, 0);
  type("x".repeat(messageLength + 1));
  click("Send");
  await h.settle();
  assert.equal(dialog().open, false);
  click("Track my order");
  click("Send");
  await h.settle();
  assert.equal(dialog().open, true);
  assert.equal(dialog().feature, "dispute");
  (dialog().onDecline as () => void)();
  assert.equal(dialog().feature, "dispute");
  assert.match(textOf(render()), /is off until/);
  assert.equal(input().value, "Track my order");
  assert.equal(calls.length, 0);
  respondWith(async () => ({ ok: false, code: "rate_limited" }));
  click("Send");
  await h.settle();
  (dialog().onAccept as () => void)();
  await h.settle();
  assert.match(textOf(render()), /usage limit reached/);
  assert.equal(input().value, "Track my order");
  assert.equal(calls.length, 1);
  respondWith(async () => reply);
  const send = findNodes(render(), (n) => textOf(n.children) === "Send" && !!n.props.onClick)[0].props
    .onClick as () => void;
  send();
  send();
  await h.settle();
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].conversationHistory, []);
  assert.ok(textOf(render()).includes(reply.reply));
  assert.doesNotMatch(textOf(render()), /Unsafe/);
  assert.equal(
    findNodes(render(), (n) => ["a", "b"].includes(n.name) || !!n.props.dangerouslySetInnerHTML).length,
    0,
  );
  assert.equal(
    controls.calls.some((c) => c.name === "router.push"),
    false,
  );
  click("Take me there");
  assert.ok(controls.calls.some((c) => c.name === "router.push" && c.args[0] === "/orders"));
  controls.queries["products.getProduct"] = { _id: "abc123" };
  controls.pathname = "/product/abc123";
  click("Pinkie");
  click("Shipping options?");
  click("Send");
  await h.settle();
  assert.equal(calls[2].currentScreen, "ProductDetail");
  assert.equal(calls[2].productId, "abc123");
  assert.equal((calls[2].conversationHistory as unknown[]).length, 2);
  render();
  assert.doesNotMatch([...values.values()].join(), /private|Track my order/);
  values.clear();
  win.dispatchEvent(new Event("storage"));
  await h.settle();
  assert.doesNotMatch(textOf(render()), /private/);
  type("retry");
  click("Send");
  await h.settle();
  assert.equal(dialog().open, true);
  assert.equal(calls.length, 3);
});

test("guest sign-in, account switch and sign-out drop drafts, history and late replies on first render", async (t) => {
  const { h, click, type, input, calls, render, controls, respondWith } = setup(t);
  controls.auth = { userId: null };
  for (const subject of ["guest", "account:a", "account:b"] as const)
    await acceptAiConsent(browserStore, subject, "dispute");
  click("Pinkie");
  for (const userId of ["a", "b", null]) {
    respondWith(async () => reply);
    type("secret");
    click("Send");
    await h.settle();
    assert.match(textOf(render()), /private/);
    assert.deepEqual(calls.at(-1)?.conversationHistory, []);
    let release!: (value: unknown) => void;
    respondWith(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    type("secret draft");
    click("Send");
    await h.settle();
    assert.match(textOf(render()), /typing/);
    controls.auth = { userId };
    assert.equal(findNodes(render(), (n) => n.name === "textarea").length, 0);
    click("Pinkie");
    release(reply);
    await h.settle();
    assert.equal(input().value, "");
    assert.doesNotMatch(textOf(render()), /private|secret/);
  }
});

test("Settings withdrawal during a send drops the late reply and keeps the draft", async (t) => {
  const { h, click, type, input, calls, render, dialog, respondWith } = setup(t);
  await acceptAiConsent(browserStore, "account:a", "dispute");
  click("Pinkie");
  type("retain me");
  let release!: (value: unknown) => void;
  respondWith(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  click("Send");
  await h.settle();
  assert.match(textOf(render()), /typing/);
  await revokeAiConsent(browserStore, "account:a");
  await h.settle();
  release(reply);
  await h.settle();
  assert.doesNotMatch(textOf(render()), /private/);
  assert.equal(input().value, "retain me");
  click("Send");
  await h.settle();
  assert.equal(dialog().open, true);
  assert.equal(calls.length, 1);
});

test("chat and recommendations reject image-only consent without the dialog gate", async (t) => {
  const { h, src, controls } = setup(t);
  await acceptAiConsent(browserStore, "account:a", "image_search");
  const { useAiActions } = h.load(resolve(src, "hooks/useAiActions.ts")) as typeof import("../../hooks/useAiActions");
  let ai!: ReturnType<typeof useAiActions>;
  h.render(() => {
    ai = useAiActions();
    return null;
  });
  await assert.rejects(ai.chat({ message: "hello" }), { code: "consent_required" });
  await assert.rejects(ai.getRecommendations({ limit: 3 }), { code: "consent_required" });
  assert.equal(controls.calls.length, 0);
});

test("invalid products omit the id and checkout closes chat without losing turns", async (t) => {
  const { h, controls, click, type, render, calls } = setup(t);
  await acceptAiConsent(browserStore, "account:a", "dispute");
  controls.pathname = "/product/bad";
  controls.queries["products.getProduct"] = new Error("invalid id");
  click("Pinkie");
  type("hello");
  click("Send");
  await h.settle();
  assert.equal(calls[0].productId, undefined);
  controls.pathname = "/checkout";
  render();
  controls.pathname = "/cart";
  assert.equal(findNodes(render(), (node) => node.name === "textarea").length, 0);
  click("Pinkie");
  assert.match(textOf(render()), /private/);
});
