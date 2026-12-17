import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { listPromotionsForAdmin, upsertPromotion } from "../../../../../convex/promotions";
import { upsertPickupPoint, listPickupPoints } from "../../../../../convex/delivery";
import { getPendingReviewListings, reviewListing, bulkReviewListings } from "../../../../../convex/products";
import { createCtx, createDb } from "../../../../../tests/support/convexFakeDb";
import { invokeFakeFunction } from "../../../../../tests/support/convexFakeActionCtx";
import { createControls, createHarness, findNodes, textOf } from "../../../../../tests/support/componentHarness";

const src = fileURLToPath(new URL("../../", import.meta.url));
test("admin and reviewer handlers reject lower roles even with a staff ID", async () => {
  const db = createDb({
    users: ["moderator", "buyer"].map((role) => ({ _id: "users|" + role, clerkId: role, role, isBanned: false })),
  });
  const adminId = "users|admin";
  const reviewerId = adminId;
  const productId = "products|a";
  for (const [fn, args] of [
    [listPromotionsForAdmin, { adminId }],
    [listPickupPoints, { includeInactive: true }],
    [
      upsertPromotion,
      { adminId, name: "Deal", type: "flash_sale", productIds: [productId], discountType: "percent", startsAt: 1, isActive: true },
    ],
    [
      upsertPickupPoint,
      {
        adminId,
        name: "Point",
        code: "P",
        address: { street: "Main", city: "Town", province: "North", country: "Zambia" },
        isActive: true,
      },
    ],
  ])
    await assert.rejects(invokeFakeFunction(fn, createCtx(db, "moderator"), args), /Unauthorized/);
  for (const [fn, args] of [
    [getPendingReviewListings, { reviewerId }],
    [reviewListing, { reviewerId, productId, decision: "approved" }],
    [bulkReviewListings, { reviewerId, productIds: [productId], decision: "approved" }],
  ])
    await assert.rejects(invokeFakeFunction(fn, createCtx(db, "buyer"), args), /Unauthorized/);
});

test("local dates, hidden targeting, bounds and explicit clearing rules", () => {
  const harness = createHarness({ controls: createControls(), aliases: { "@/": src } });
  const { dealFields, pointFields, localTime } = harness.load(
    src + "components/admin/AdminEditors.tsx",
  ) as typeof import("./AdminEditors");
  const startsAt = new Date(2026, 5, 4, 18, 20, 15, 375).getTime();
  const row = { _id: "deal", startsAt, sellerId: "seller", categoryId: "category", createdAt: 10 } as unknown as Parameters<
    typeof dealFields
  >[1];
  const data = new FormData();
  for (const [k, v] of Object.entries({
    name: "Deal",
    type: "flash_sale",
    discount: "percent",
    products: "p1, p2",
    priority: "4",
    start: localTime(startsAt),
    amount: "100",
  }))
    data.set(k, v);
  assert.equal(data.get("start"), "2026-06-04T18:20:15.375");
  assert.deepEqual(dealFields(data, row), {
    promotionId: "deal",
    sellerId: "seller",
    categoryId: "category",
    name: "Deal",
    type: "flash_sale",
    discountType: "percent",
    productIds: ["p1", "p2"],
    priority: 4,
    startsAt,
    endsAt: undefined,
    discountValue: 100,
    isActive: false,
  });
  for (const [key, invalid] of [
    ["priority", "Infinity"],
    ["priority", "-1"],
    ["amount", "101"],
    ["amount", "0"],
    ["products", ", "],
    ["end", localTime(startsAt)],
  ]) {
    const saved = data.get(key);
    data.set(key, invalid);
    assert.throws(() => dealFields(data, row));
    if (saved) data.set(key, String(saved));
    else data.delete(key);
  }
  assert.throws(() => dealFields(data, { ...row!, endsAt: startsAt + 1 }), /cannot be cleared/);
  const point = { zoneId: "z", address: { country: "Malawi" }, contactPhone: "old" } as unknown as Parameters<typeof pointFields>[1];
  assert.throws(() => pointFields(data, point), /zone cannot be cleared/);
  for (const key of ["street", "city", "province", "code", "zone"]) data.set(key, key);
  const result = pointFields(data, point);
  assert.equal(result.contactPhone, "");
  assert.equal(result.address.country, "Malawi");
});

const first = { _id: "a", title: "Brakes", price: 20, status: "pending_review", updatedAt: 1 };
const second = { ...first, _id: "b", title: "Battery" };
const queue = "products.getPendingReviewListings";
function setup() {
  const controls = createControls();
  controls.auth = { status: "ready", user: { _id: "admin", role: "admin" } };
  controls.queries[queue] = [first, second];
  const harness = createHarness({
    controls,
    aliases: { "@/": src },
    effects: true,
    files: {
      [src + "hooks/useAccountAccess.ts"]: { useAccountAccess: () => controls.auth },
      [src + "hooks/useAiActions.ts"]: { useAiActions: () => ({}) },
      [src + "hooks/useAiConsentGate.tsx"]: { useAiConsentGate: () => ({}) },
    },
  });
  const page = harness.load(src + "app/(admin)/admin/products/review/page.tsx").default;
  const render = () => harness.render(page).tree;
  const change = (label: string, value = "") => {
    const field = findNodes(render(), (n) => n.props["aria-label"] === label)[0];
    (field.props.onChange as (e: object) => void)({ target: { checked: true, value } });
  };
  const click = (name: string) =>
    findNodes(render(), (n) => !!n.props.onClick && textOf(n.children) === name)[0].props.onClick as () => void;
  return { controls, change, click, text: () => textOf(render()) };
}

test("live additions, departures, search and switching accounts scope selection and drafts", () => {
  const { controls, change, click, text } = setup();
  change("Select Brakes");
  controls.queries[queue] = [first, second, { ...first, _id: "c" }];
  assert.match(text(), /Review selected \(1\)/);
  controls.queries[queue] = [second];
  assert.match(text(), /Review selected \(0\)/);
  controls.queries[queue] = [first, second];
  change("Select Battery");
  change("Search listings", "brakes");
  change("Search listings");
  assert.match(text(), /Review selected \(0\)/);
  change("Select Brakes");
  click("Review")();
  click("Reject")();
  assert.match(text(), /Enter notes/);
  controls.auth.user = { _id: "mod", role: "moderator" };
  assert.doesNotMatch(text(), /Enter notes|Review selected \(1\)/);
});

test("single review refuses a changed version, withdrawn or missing listing", async () => {
  for (const current of [{ ...first, updatedAt: 2 }, { ...first, status: "active" }, null]) {
    const { controls, click, text } = setup();
    controls.queries["products.getProduct"] = current;
    click("Review")();
    click("Approve")();
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(text(), /Nothing submitted.*Brakes/);
    assert.ok(!controls.calls.some((c) => c.name.startsWith("mutation:")));
  }
});

test("bulk confirmation, double click, partial count and notice after live removal", async () => {
  const { controls, change, click, text } = setup();
  const products = [first, second];
  Object.defineProperty(controls.queries, "products.getProduct", { get: () => products.shift() });
  controls.mutations["products.bulkReviewListings"] = async () => {
    controls.queries[queue] = [second];
    text();
    return { updatedCount: 1, updatedProductIds: ["a"] };
  };
  change("Select Brakes");
  change("Select Battery");
  click("Review selected (2)")();
  const send = click("Approve");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      confirm: (message: string) => {
        assert.match(message, /Approve.*2/);
        return true;
      },
    },
  });
  try {
    send();
    send();
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controls.calls.filter((c) => c.name.startsWith("mutation:")).length, 1);
  assert.match(text(), /Updated 1 of 2.*Battery/);
});

test("corrections keep category levels consistent and send trimmed notes and SKU", async () => {
  const { controls, change, click, text } = setup();
  const product = { ...first, categoryId: "old", subcategoryId: "old2", classificationId: "old3", sku: "old" };
  controls.queries[queue] = [product];
  controls.queries["products.getProduct"] = product;
  controls.queries["categories.getCategoriesTree"] = [{ _id: "x", subcategories: [{ _id: "y", classifications: [{ _id: "z" }] }] }];
  click("Review")();
  change("Category", "x");
  click("Approve")();
  assert.match(text(), /Saved levels cannot be cleared/);
  change("Subcategory", "y");
  change("Classification", "z");
  change("SKU", " ABC ");
  change("Notes", " Add photo ");
  click("Request changes")();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(controls.calls.find(c => c.name === "mutation:products.reviewListing")?.args[0], {
    reviewerId: "admin", productId: "a", decision: "changes_requested", reviewNotes: "Add photo",
    correctedCategoryId: "x", correctedSubcategoryId: "y", correctedClassificationId: "z", skuOverride: "ABC",
  });
});
