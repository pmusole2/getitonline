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
import * as api from "../../../../../convex/notifications";
import { notificationTarget, type Notification } from "./target";

test("every notification type uses only known destinations, including when IDs are absent", () => {
  const data = {
    orderId: "o",
    productId: "p",
    conversationId: "c",
    disputeId: "d",
  };
  const order = "/orders/o",
    product = "/product/p",
    listing = "/sell#listing-p",
    wallet = "/wallet";
  const expected: Record<Notification["type"], [string, string?]> = {
    order_placed: [order],
    order_status_update: [order],
    delivery_update: [order],
    return_update: [order],
    dispute_update: ["/disputes/d"],
    new_message: ["/messages/c"],
    new_review: [order],
    product_sold: [order],
    payment_received: [order, wallet],
    payment_failed: [order, wallet],
    funds_released: [order, wallet],
    wallet_credit: [wallet, wallet],
    wallet_debit: [wallet, wallet],
    withdrawal_initiated: [wallet, wallet],
    withdrawal_completed: [wallet, wallet],
    withdrawal_failed: [wallet, wallet],
    product_submitted: ["/admin/products/review#listing-p"],
    listing_approved: [listing],
    listing_rejected: [listing],
    listing_changes_requested: [listing],
    low_stock: [listing],
    cart_reminder: ["/cart", "/cart"],
    price_drop: [product],
    scarcity_alert: [product],
    product_recommendation: [product],
    promo_code: [product],
    flash_sale: [product],
    system: [order],
  };
  for (const type of Object.keys(expected) as Notification["type"][]) {
    assert.equal(notificationTarget({ type, data }), expected[type][0], type);
    assert.equal(notificationTarget({ type }), expected[type][1], type);
  }
  for (const type of ["new_message", "dispute_update"] as const) {
    assert.equal(
      notificationTarget({ type, data: { disputeId: "d" } }),
      "/disputes/d",
    );
    assert.equal(
      notificationTarget({ type, data: { disputeId: "../admin", orderId: "o" } }),
      order,
    );
  }
  for (const productId of ["../admin", "https://invalid.test", "a?b", 42, {}])
    assert.equal(
      notificationTarget({
        type: "system",
        data: { productId, url: "https://invalid.test" },
      }),
      undefined,
    );
  assert.equal(
    notificationTarget({ type: "product_sold", data: { productId: "p" } }),
    product,
  );
  assert.equal(
    notificationTarget({ type: "system", data: { walletId: "w" } }),
    wallet,
  );
});

const row = {
  _id: "n",
  userId: "a",
  isRead: false,
  title: "Private",
  message: "Details",
  createdAt: 1,
  type: "new_message",
  data: { conversationId: "c" },
};
test("actual notification handlers isolate reads, counts and both mutations", async () => {
  const ctx = createCtx(
    createDb({
      users: [{ _id: "a", clerkId: "a", isBanned: false }],
      notifications: [row, { ...row, _id: "other", userId: "b" }],
    }),
    "a",
  );
  assert.deepEqual(await handlerOf(api.getUserNotifications)(ctx, {}), [row]);
  assert.equal(await handlerOf(api.getUnreadCount)(ctx, {}), 1);
  await assert.rejects(
    handlerOf(api.markAsRead)(ctx, { notificationId: "other" }),
    /Unauthorized/,
  );
  assert.deepEqual(await handlerOf(api.markAllAsRead)(ctx, {}), { marked: 1 });
  assert.equal((await ctx.db.get("other"))?.isRead, false);
});

function setup() {
  const controls = createControls();
  controls.auth = { status: "ready", user: { _id: "a" } };
  controls.queries = {
    "notifications.getUserNotifications": [row],
    "notifications.getUnreadCount": 1,
  };
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const harness = createHarness({
    controls,
    aliases: { "@/": src },
    files: {
      [src + "hooks/useAccountAccess.ts"]: {
        useAccountAccess: () => controls.auth,
      },
    },
  });
  const page = harness.load(
    src + "components/notifications/Notifications.tsx",
  ).Notifications;
  return { controls, harness, render: () => harness.render(page, {}).tree };
}

test("mark failure cannot block navigation and stale rows stay hidden on switch", async () => {
  const { controls, harness, render } = setup();
  controls.mutations["notifications.markAsRead"] = async () => {
    throw Error("offline");
  };
  const click = findNodes(
    render(),
    (node) =>
      node.name === "button" && textOf(node.children).includes("Private"),
  )[0].props.onClick;
  assert.ok(typeof click === "function");
  click();
  await harness.settle();
  assert.deepEqual(controls.calls.find((c) => c.name === "router.push")?.args, [
    "/messages/c",
  ]);
  assert.match(textOf(render()), /Couldn’t mark notification/);
  controls.auth.user = { _id: "b" };
  assert.doesNotMatch(textOf(render()), /Private|Details|Couldn’t|unread/);
});

test("mark all remains available for older unread items and reports failure", async () => {
  const { controls, harness, render } = setup();
  controls.queries["notifications.getUserNotifications"] = Array.from(
    { length: 50 },
    (_, i) => ({ ...row, _id: String(i), isRead: true }),
  );
  controls.mutations["notifications.markAllAsRead"] = async () => {
    throw Error("offline");
  };
  assert.match(textOf(render()), /Showing latest 50/);
  assert.ok(pressButton(render(), "Mark all read", "onClick"));
  await harness.settle();
  assert.match(textOf(render()), /Couldn’t mark all/);
});
