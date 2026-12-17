import { ConvexError } from "convex/values";
import { formatZMW, resolvePaymentAvailability, detectProvider } from "@gettitonline/shared";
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

function setup(page = "orders/[id]", upload?: () => Promise<unknown>) {
  const controls = createControls();
  controls.auth = { status: "ready", user: seller };
  controls.params = { id: order._id };
  controls.queries = {
    "orders.getOrder": order,
    "vendors.getMyVendorProfile": { ownerUserId: seller._id, status: "approved" },
    "orders.getSellerOrders": [],
    "orders.getManagedCatalogOrders": [],
  };
  const harness = createHarness({
    controls,
    effects: true,
    packages: { "convex/values": { ConvexError }, "@gettitonline/shared": { formatZMW, resolvePaymentAvailability, detectProvider } },
    aliases: { "@/": src },
    files: {
      ...(upload ? { [src + "hooks/useStorageUpload.ts"]: { useStorageUpload: () => upload } } : {}),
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
  controls.queries["orders.getOrder"] = null;
  const absent = textOf(render().tree);
  assert.match(absent, /We couldn't show this order.*may not exist.*may not have access.*connection failed.*Try again.*Back to Orders/);
  for (const value of [
    new Error("Internal request detail"),
    new Error("Unauthorized"),
    new Error("[CONVEX Q(orders:getOrder)] Uncaught Error: Unauthorized\n  Called by client"),
    new Error("[CONVEX Q(orders:getOrder)] Server Error\n  Called by client"),
    order,
  ]) {
    controls.queries["orders.getOrder"] = value;
    const content = textOf(render().tree);
    assert.equal(content, absent);
    assert.doesNotMatch(content, /Private Street|ORD-123|Unauthorized|Internal request detail|Server Error/);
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
  assert.ok(findNodes(render().tree, (n) => n.props.href === "/admin/orders").length);
  assert.doesNotMatch(content, /Start Processing/);
});

const received = {
  _id: "returns|1",
  status: "received",
  orderId: order._id,
  buyerId: order.buyerId,
  sellerId: seller._id,
  reason: "wrong_item",
  description: "Synthetic return",
  requestedItems: [{productId: "product", quantity: 2}],
};

function refundSetup() {
  const page = setup("sell/returns");
  page.controls.queries["delivery.getReturnRequests"] = [received];
  page.controls.queries["escrow.getEscrowByOrder"] = { ...received, grossAmount: 125.75 };
  click(page.render(), "Refund buyer");
  return page;
}

test("full refund requires confirmation, one submission and both accounting proofs", async () => {
  for (const [outcome, status, expected] of [
    ["applied", "refunded", "Buyer refunded."],
    ["applied", "received", "Refund unconfirmed"],
    ["review", "received", "Refund pending review"],
    [null, "refunded", "Refund unconfirmed"],
    ["refused", "received", "Escrow released"],
  ] as const) {
    const { render, controls, settle } = refundSetup();
    const calls: unknown[] = [];
    controls.mutations["delivery.reviewReturnRequest"] = async (args) => {
      calls.push(args);
      if (outcome === "refused") throw new ConvexError("Escrow released");
      if (status === "refunded") {
        controls.queries["delivery.getReturnRequests"] = [{ ...received, status }];
        render();
      }
      return { accountingOutcome: outcome, status };
    };
    const view = render();
    assert.match(textOf(view.tree), /125\.75/);
    assert.equal(controls.calls.filter((c) => c.name.startsWith("mutation:")).length, 0);
    click(view, "Confirm full refund");
    click(view, "Confirm full refund");
    await settle();
    assert.deepEqual(calls, [{ returnRequestId: received._id, status: "refunded" }]);
    const content = textOf(render().tree);
    assert.ok(content.includes(expected), content);
    if (outcome === "review" || status === "refunded") {
      click(view, "Confirm full refund");
      await settle();
      assert.equal(calls.length, 1);
    }
    if (expected !== "Buyer refunded.") assert.doesNotMatch(content, /Buyer refunded/);
  }
});

test("seller changes clear return data and invalidate an open confirmation", () => {
  const { render, controls } = refundSetup();
  const stale = render();
  assert.match(textOf(stale.tree), /Synthetic return/);
  controls.auth.user = { ...seller, _id: "users|other", clerkId: "other" };
  assert.doesNotMatch(textOf(render().tree), /Synthetic return|125\.75/);
  click(stale, "Confirm full refund");
  assert.equal(controls.calls.filter((c) => c.name.startsWith("mutation:")).length, 0);
});

test("only sellers read returns and reviews, staff use the company identity", () => {
  for (const path of ["sell/returns", "sell/reviews"]) {
    const { render, controls } = setup(path);
    controls.queries["vendors.getMyVendorProfile"] = null;
    assert.deepEqual(
      render()
        .queryCalls.filter((q) => q.args !== "skip")
        .map((q) => q.name),
      ["vendors.getMyVendorProfile"],
    );
    controls.auth.user = { ...seller, role: "admin" };
    controls.queries["platform.getStorefront"] = { companySellerUserId: "company" };
    controls.queries["delivery.getReturnRequests"] = [
      received,
      { ...received, _id: "2", sellerId: "company", description: "Company item" },
    ];
    const view = render();
    if (path === "sell/returns") {
      assert.match(textOf(view.tree), /Company item/);
      assert.doesNotMatch(textOf(view.tree), /Synthetic return/);
    } else {
      assert.deepEqual(view.queryCalls.find((q) => q.name === "reviews.getSellerReviews")?.args, {
        sellerId: "company",
      });
    }
  }
});

test("suspended vendors retain orders and both seller views include the full packing slip", () => {
  const packed = {
    ...order,
    sellerPayout: 112.85,
    deliveryMethodName: "Local courier",
    shippingAddress: {
      street: "Test Road",
      city: "Test City",
      province: "Test Province",
      phone: "test-phone",
    },
    items: [
      {
        title: "Shirt",
        quantity: 2,
        selectedVariantOptions: [{ name: "Size", value: "L" }],
        selectedAddOns: [{ name: "Gift box" }],
      },
    ],
  };
  for (const page of ["sell/orders", "orders/[id]"]) {
    const { render, controls } = setup(page);
    controls.queries["vendors.getMyVendorProfile"] = { ownerUserId: seller._id, status: "suspended" };
    controls.queries["orders.getSellerOrders"] = [packed];
    controls.queries["orders.getOrder"] = packed;
    const content = textOf(render().tree);
    for (const part of [
      "Packing Slip",
      order.orderNumber,
      "processing",
      "Local courier",
      "Test Road",
      "Test City",
      "Test Province",
      "test-phone",
      "Shirt",
      "Size: L",
      "Gift box",
      "x2",
      "112.85",
    ]) {
      assert.ok(content.includes(part), part);
    }
  }
});

test("workspace selects seller escrow, inventory and orders by account", () => {
  const { render, controls } = setup("sell");
  controls.queries["vendors.getMyVendorProfile"] = { ownerUserId: seller._id, status: "approved", address: {} };
  controls.queries["platform.getStorefront"] = { companySellerUserId: "company" };
  for (const [role, sellerId, products, orders] of [
    ["user", seller._id, "getMyListings", "getSellerOrders"],
    ["catalog_manager", "company", "getManagedCatalogProducts", "getManagedCatalogOrders"],
  ]) {
    controls.auth.user = { ...seller, role };
    const reads = render().queryCalls.filter((q) => q.args !== "skip");
    assert.deepEqual(
      reads.filter((q) => q.name.startsWith("products.") || q.name.startsWith("orders.")).map((q) => q.name),
      [`products.${products}`, `orders.${orders}`],
    );
    assert.deepEqual(reads.find((q) => q.name === "escrow.getSellerPendingEscrow")?.args, { sellerId });
  }
});

test("refund requires matching escrow and closes when the request changes status", () => {
  const { render, controls } = refundSetup();
  const stale = render();
  for (const escrow of [
    null,
    ...["buyerId", "sellerId", "orderId"].map((key) => ({ ...received, grossAmount: 125, [key]: "other" })),
  ]) {
    controls.queries["escrow.getEscrowByOrder"] = escrow;
    const view = render();
    assert.ok(
      findNodes(view.tree, (n) => textOf(n.children) === "Confirm full refund" && n.props.disabled === true).length,
    );
    click(view, "Confirm full refund");
    assert.equal(controls.calls.filter((c) => c.name.startsWith("mutation:")).length, 0);
  }
  controls.queries["delivery.getReturnRequests"] = [{ ...received, status: "closed" }];
  assert.doesNotMatch(textOf(render().tree), /Confirm full refund/);
  controls.queries["delivery.getReturnRequests"] = [received];
  assert.ok(render().queryCalls.every((q) => q.name !== "escrow.getEscrowByOrder" || q.args === "skip"));
  click(stale, "Confirm full refund");
  assert.equal(controls.calls.filter((c) => c.name.startsWith("mutation:")).length, 0);
});

test("returns exclude moderators and suspended vendors, orders allow only approved and suspended owners", () => {
  for (const [role, status] of [
    ["moderator", "approved"],
    ["user", "suspended"],
  ]) {
    const { controls, render } = setup("sell/returns");
    controls.auth.user = { ...seller, role };
    controls.queries["vendors.getMyVendorProfile"] = { ownerUserId: seller._id, status };
    assert.match(textOf(render().tree), /Approved seller access required/);
    assert.ok(render().queryCalls.every((q) => q.name !== "delivery.getReturnRequests"));
  }
  const { controls, render } = setup("sell/orders");
  for (const status of ["pending", "changes_requested", "approved", "suspended"]) {
    controls.queries["vendors.getMyVendorProfile"] = { ownerUserId: seller._id, status };
    assert.equal(
      render().queryCalls.some((q) => q.name === "orders.getSellerOrders" && q.args !== "skip"),
      ["approved", "suspended"].includes(status),
    );
  }
});

test("listing filter is reset on account change", () => {
  const { controls, render } = setup("sell");
  controls.queries["products.getMyListings"] = [];
  function select() {
    return findNodes(render().tree, (n) => n.name === "select")[0].props;
  }
  for (const id of ["one", "two"]) {
    controls.auth.user = { ...seller, _id: id, clerkId: id };
    controls.queries["vendors.getMyVendorProfile"] = { ownerUserId: id, status: "approved", address: {} };
    assert.equal(select().value, "all");
    (select().onChange as (e: unknown) => void)({ target: { value: "active" } });
    assert.equal(select().value, "active");
    assert.doesNotMatch(textOf(render().tree), /No listings yet/);
  }
});

test("packing slips are limited to active fulfilment and never shown to buyers", () => {
  const { controls, render } = setup();
  for (const status of [
    "pending_payment",
    "paid",
    "processing",
    "shipped",
    "delivered",
    "completed",
    "cancelled",
    "disputed",
  ]) {
    controls.queries["orders.getOrder"] = { ...order, status };
    controls.auth.user = seller;
    assert.equal(textOf(render().tree).includes("Packing slip"), ["paid", "processing", "shipped"].includes(status));
    controls.auth.user = { ...seller, _id: order.buyerId };
    assert.doesNotMatch(textOf(render().tree), /Packing slip|Mark Shipped|Start Processing/);
  }
});

function buyerPage(upload?: () => Promise<unknown>) {
  const page = setup("orders/[id]", upload);
  const { controls } = page;
  controls.auth.user = { ...seller, _id: order.buyerId };
  Object.assign(controls.queries, {
    "orders.getOrder": {
      ...order,
      status: "completed",
      updatedAt: Date.now(),
      items: [{ productId: "product", title: "Shirt", quantity: 2, price: 10 }],
    },
    "delivery.getOrderReturnRequests": [],
    "delivery.getOrderTrackingEvents": [],
    "reviews.getReviewByOrder": null,
    "reviews.canReviewOrder": { canReview: true },
  });
  return page;
}

function change(view: RenderResult, name: string, target: unknown, index = 0) {
  const node = findNodes(view.tree, (n) => n.name === name || n.props.type === name)[index];
  assert.ok(node, name);
  (node.props.onChange as (e: unknown) => void)({ target });
}

test("return validates before upload, sends selected quantities once and records tracking", async () => {
  let uploads = 0;
  const { render, controls, settle } = buyerPage(async () => {
    uploads++;
    return { status: "uploaded", url: "https://example.invalid/photo" };
  });
  click(render(), "Request return");
  change(render(), "file", { files: [{ type: "image/jpeg" }] });
  click(render(), "Submit return");
  assert.equal(uploads, 0);
  assert.match(textOf(render().tree), /Describe the reason/);
  change(render(), "textarea", { value: "Wrong size arrived" });
  change(render(), "number", { value: "3" });
  click(render(), "Submit return");
  assert.equal(uploads, 0);
  change(render(), "number", { value: "1" });
  const view = render();
  click(view, "Submit return");
  click(view, "Submit return");
  await settle();
  assert.equal(uploads, 1);
  assert.deepEqual(
    controls.calls.filter((c) => c.name.startsWith("mutation:")).map((c) => c.args[0]),
    [
      {
        orderId: order._id,
        reason: "not_as_described",
        requestedItems: [{ productId: "product", quantity: 1 }],
        description: "Wrong size arrived",
        evidenceUrls: ["https://example.invalid/photo"],
      },
      { orderId: order._id, status: "return_requested", message: "Return requested for order ORD-123." },
    ],
  );
});

test("photo review stops after order or account switch, otherwise publishes once", async () => {
  for (const next of ["order", "account", "same"]) {
    let finish = () => {};
    const { controls, render, settle } = buyerPage(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ status: "uploaded", url: "https://example.invalid/photo" });
        }),
    );
    controls.queries["delivery.getOrderReturnRequests"] = [received];
    click(render(), "Leave review");
    change(render(), "select", { value: "4" });
    change(render(), "file", { files: [{ type: "image/jpeg" }] });
    const view = render();
    click(view, "Publish review");
    click(view, "Publish review");
    if (next === "order") {
      controls.params = { id: "orders|2" };
      controls.queries["orders.getOrder"] = { ...order, _id: "orders|2", status: "completed" };
    }
    if (next === "account") controls.auth.user = seller;
    render();
    finish();
    await settle();
    const calls = controls.calls.filter((c) => c.name.startsWith("mutation:"));
    assert.deepEqual(
      calls.map((c) => c.args[0]),
      next === "same"
        ? [
            {
              orderId: order._id,
              rating: 4,
              comment: undefined,
              title: undefined,
              photoUrls: ["https://example.invalid/photo"],
            },
          ]
        : [],
    );
  }
});

test("order activity respects eligibility, escrow proof and seller access", () => {
  const { render, controls } = buyerPage();
  const q = controls.queries;
  q["reviews.canReviewOrder"] = { canReview: false };
  q["delivery.getOrderReturnRequests"] = [received];
  q["escrow.getEscrowByOrder"] = { ...received, status: "held", lifecycleProof: { state: { kind: "pending" } } };
  const buyer = textOf(render().tree);
  assert.match(buyer, /Payment needs review/);
  assert.doesNotMatch(buyer, /Request return|Leave review|Manage returns|Add tracking event/);
  q["delivery.getOrderReturnRequests"] = [];
  q["orders.getOrder"] = { ...order, status: "completed", updatedAt: Date.now() - 8 * 86400000 };
  assert.doesNotMatch(textOf(render().tree), /Request return/);
  controls.auth.user = seller;
  q["delivery.getOrderReturnRequests"] = [received];
  q["orders.getOrder"] = { ...order, status: "shipped" };
  q["reviews.getReviewByOrder"] = { rating: 4 };
  q["disputes.getDisputeByOrder"] = { _id: "case", status: "open" };
  const view = render();
  assert.ok(findNodes(view.tree, (n) => n.props.href === "/sell/returns").length);
  assert.match(textOf(view.tree), /No comment/);
  assert.match(textOf(view.tree), /Add tracking event/);
  controls.auth.user = { ...seller, _id: "admin", role: "admin" };
  assert.match(textOf(render().tree), /View dispute/);
  controls.auth.user = { ...seller, _id: "unrelated" };
  assert.ok(render().queryCalls.every((q) => !/^(delivery|reviews|disputes|escrow)\./.test(q.name)));
});

test("a paid order only keeps checkout notices relevant after payment", () => {
  const checkout = { error: "Checkout notice", errorCode: "" };
  const harness = createHarness({
    controls: createControls(),
    aliases: { "@/": src },
    packages: { "@gettitonline/shared": { formatZMW, resolvePaymentAvailability, detectProvider } },
    files: { [src + "hooks/useWalletCheckout.ts"]: { useWalletCheckout: () => checkout } },
  });
  const panel = harness.load(src + "components/orders/PendingPayment.tsx").PendingPayment;
  const show = (status: string) =>
    textOf(harness.render(panel, { order: { ...order, status }, user: seller }).tree);
  for (const [code, message, keep] of [
    ["order_not_pending", "No longer awaiting payment", true],
    ["evidence_review", "Do not pay again", true],
    ["insufficient_funds", "Balance too low", false],
    ["not_started", "Provider unavailable", false],
    ["", "Cannot verify storage. Contact support before paying.", false],
  ] as const) {
    Object.assign(checkout, { errorCode: code || undefined, error: message });
    assert.ok(show("pending_payment").includes(message));
    assert.equal(show("paid").includes(message), keep, message);
  }
});
