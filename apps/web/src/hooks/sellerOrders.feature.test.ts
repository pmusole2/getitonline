import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  textOf,
  findNodes,
  type RenderResult,
} from "../../../../tests/support/componentHarness";
import { createCtx, createDb } from "../../../../tests/support/convexFakeDb";
import { invokeFakeFunction } from "../../../../tests/support/convexFakeActionCtx";
import * as orders from "../../../../convex/orders";
import { addOrderTrackingEvent } from "../../../../convex/delivery";

const src = fileURLToPath(new URL("../", import.meta.url));
const seller = {
  _id: "users|seller",
  clerkId: "seller",
  role: "user",
  isBanned: false,
};
const order = {
  _id: "orders|1",
  orderNumber: "ORD-123",
  sellerId: seller._id,
  buyerId: "users|buyer",
  status: "processing",
  items: [],
  shippingAddress: { street: "Private Street" },
  createdAt: 1,
};

function setup(page = "orders/[id]") {
  const controls = createControls();
  controls.auth = { status: "ready", user: seller };
  controls.params = { id: order._id };
  controls.queries = {
    "orders.getOrder": order,
    "vendors.getMyVendorProfile": { status: "approved" },
    "orders.getSellerOrders": [],
    "orders.getManagedCatalogOrders": [],
  };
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
  const component = harness.load(
    src + "app/(main)/" + page + "/page.tsx",
  ).default;
  return {
    controls,
    render: () => harness.render(component),
    settle: harness.settle,
  };
}

function click(result: RenderResult, label: string) {
  const button = findNodes(
    result.tree,
    (node) =>
      textOf(node.children).includes(label) &&
      typeof node.props.onClick === "function",
  )[0];
  assert.ok(button, label);
  return (button.props.onClick as () => void)();
}

test("approved vendor reads own orders, staff prefer company orders, pending vendors cannot query either", () => {
  const { render, controls } = setup("sell/orders");
  const reads = () =>
    render().queryCalls.filter(
      (q) => q.name.startsWith("orders.") && q.args !== "skip",
    );
  assert.deepEqual(reads(), [
    { name: "orders.getSellerOrders", args: { sellerId: seller._id } },
  ]);
  controls.queries["vendors.getMyVendorProfile"] = { status: "pending" };
  assert.deepEqual(reads(), []);
  assert.ok(findNodes(render().tree, (n) => n.props.href === "/sell").length);
  controls.auth.user = { ...seller, role: "catalog_manager" };
  assert.deepEqual(reads(), [
    { name: "orders.getManagedCatalogOrders", args: {} },
  ]);
});

test("seller ships through real handlers and cannot confirm, release or cancel", async () => {
  const { render, controls, settle } = setup();
  const db = createDb({
    users: [seller],
    orders: [{ ...order }],
    notifications: [],
    orderTrackingEvents: [],
  });
  const ctx = createCtx(db, "seller");
  controls.mutations["orders.markAsShipped"] = async (args) =>
    invokeFakeFunction(orders.markAsShipped, ctx, args);
  controls.mutations["delivery.addOrderTrackingEvent"] = async (args) =>
    invokeFakeFunction(addOrderTrackingEvent, ctx, args);
  const view = render();
  assert.match(textOf(view.tree), /Private Street/);
  assert.doesNotMatch(textOf(view.tree), /Cancel Order/);
  click(view, "Mark Shipped");
  for (const [id, value] of [
    ["carrier", " Local "],
    ["tracking", " ZX-1 "],
  ]) {
    const input = findNodes(render().tree, (node) => node.props.id === id)[0];
    assert.ok(input);
    (input.props.onChange as (event: unknown) => void)({ target: { value } });
  }
  click(render(), "Mark as Shipped");
  await settle();
  assert.equal(db.tables.orders?.[0]?.status, "shipped");
  assert.equal(db.tables.orderTrackingEvents?.[0]?.status, "in_transit");
  assert.equal(db.tables.orders?.[0]?.trackingNumber, "ZX-1");
  assert.equal(db.tables.orderTrackingEvents?.[0]?.carrier, "Local");
  for (const status of ["shipped", "delivered"]) {
    controls.queries["orders.getOrder"] = { ...order, status };
    assert.doesNotMatch(
      textOf(render().tree),
      /Confirm Delivery|Complete & Release/,
    );
  }
});

test("outsider denied by backend sees an unavailable page without private data", async () => {
  const { render, controls } = setup();
  const outsider = { ...seller, _id: "users|other", clerkId: "other" };
  controls.auth.user = outsider;
  const ctx = createCtx(
    createDb({ users: [outsider], orders: [order] }),
    "other",
  );
  const args = { orderId: order._id };
  await assert.rejects(
    invokeFakeFunction(orders.getOrder, ctx, args),
    /Unauthorized/,
  );
  await assert.rejects(
    invokeFakeFunction(orders.getSellerOrders, ctx, { sellerId: seller._id }),
    /Unauthorized/,
  );
  await assert.rejects(
    invokeFakeFunction(orders.markAsShipped, ctx, args),
    /Unauthorized/,
  );
  await assert.rejects(
    invokeFakeFunction(addOrderTrackingEvent, ctx, {
      ...args,
      status: "in_transit",
      message: "test",
    }),
    /Unauthorized/,
  );
  for (const value of [new Error("Unauthorized"), order]) {
    controls.queries["orders.getOrder"] = value;
    const content = textOf(render().tree);
    assert.match(content, /Order Not Found/);
    assert.doesNotMatch(content, /Private Street|ORD-123|Unauthorized/);
  }
});

test("switch during processing prevents stale tracking and repeat clicks", async () => {
  const { render, controls, settle } = setup();
  controls.queries["orders.getOrder"] = { ...order, status: "paid" };
  let finish = () => {};
  controls.mutations["orders.updateOrderStatus"] = () =>
    new Promise<void>((resolve) => {
      finish = resolve;
    });
  const view = render();
  click(view, "Start Processing");
  controls.auth.user = { ...seller, _id: "users|other", clerkId: "other" };
  render();
  click(view, "Start Processing");
  finish();
  await settle();
  assert.deepEqual(
    controls.calls
      .filter((c) => c.name.startsWith("mutation:"))
      .map((c) => c.name),
    ["mutation:orders.updateOrderStatus"],
  );
});

test("company staff process a company order and notify the buyer, admins cannot fulfil other vendors' orders", async () => {
  const { render, controls, settle } = setup();
  controls.auth.user = {
    ...seller,
    _id: "users|staff",
    role: "catalog_manager",
  };
  controls.queries["platform.getStorefront"] = {
    companySellerUserId: order.sellerId,
  };
  controls.queries["orders.getOrder"] = { ...order, status: "paid" };
  const view = render();
  assert.doesNotMatch(textOf(view.tree), /Mark Shipped/);
  click(view, "Start Processing");
  await settle();
  assert.deepEqual(
    controls.calls
      .filter((c) => c.name.startsWith("mutation:"))
      .map((c) => c.args[0]),
    [
      { orderId: order._id, status: "processing" },
      {
        orderId: order._id,
        status: "processing",
        message: "Order ORD-123 is being prepared by the seller.",
      },
    ],
  );
  controls.auth.user = { ...seller, _id: "users|admin", role: "admin" };
  controls.queries["platform.getStorefront"] = {
    companySellerUserId: "users|other",
  };
  const content = textOf(render().tree);
  assert.match(content, /Private Street/);
  assert.doesNotMatch(content, /Start Processing/);
});
