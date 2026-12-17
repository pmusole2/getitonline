import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import * as shared from "@gettitonline/shared";
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
} from "../../../../../tests/support/componentHarness";
import { createCtx, createDb } from "../../../../../tests/support/convexFakeDb";
import { invokeFakeFunction } from "../../../../../tests/support/convexFakeActionCtx";
import { addToCart, getCart } from "../../../../../convex/cart";
import { resolveLinePricing } from "../../../../../convex/lib/checkoutQuote";
import { deleteReview } from "../../../../../convex/reviews";

const src = fileURLToPath(new URL("../../", import.meta.url));
const buyer = {
  _id: "users|buyer",
  clerkId: "buyer",
  role: "user",
  isBanned: false,
  address: { city: "Ndola" },
};
const product = {
  _id: "products|p",
  sellerId: "users|s",
  title: "Lamp",
  price: 50,
  quantity: 4,
  images: [],
  views: 91,
  createdAt: 1,
  categoryId: "categories|c",
  status: "active",
  location: { city: "Kitwe", province: "Copperbelt" },
  weightKg: 2,
  variantCombinations: [
    {
      id: "blue",
      sku: "B",
      attributes: [{ name: "Color", value: "Blue" }],
      stock: 2,
      price: 60,
      status: "active",
    },
  ],
  addOns: [
    { name: "Cable", price: 2, isRequired: true },
    { name: "Wrap", price: 3.5, isRequired: false, description: "Paper" },
  ],
};
function setup(page = "product", signedIn = true) {
  const controls = createControls();
  controls.auth = {
    isLoading: false,
    isSignedIn: signedIn,
    user: signedIn ? buyer : null,
    syncFailed: false,
  };
  controls.params = { id: page === "product" ? product._id : product.sellerId };
  controls.queries = {
    "products.getProduct": product,
    "vendors.getVendorStorefront": {
      displayName: "Lighting",
      totalSales: 4,
      rating: 4,
    },
    "reviews.getSellerReviews": [{ _id: "reviews|1", rating: 4, createdAt: 1 }],
  };
  const guest: shared.GuestCartItem[] = [];
  const h = createHarness({
    controls,
    aliases: { "@/": src },
    packages: { "@gettitonline/shared": shared },
    files: {
      [src + "hooks/useAuth.ts"]: { useAuth: () => controls.auth },
      [src + "providers/GuestCartProvider.tsx"]: {
        useGuestCart: () => ({
          addItem: (item: shared.GuestCartItem) => guest.push(item),
        }),
      },
    },
  });
  const component = h.load(
    src + "app/(main)/" + page + "/[id]/page.tsx",
  ).default;
  const render = () => h.render(component);
  const button = (label: string) =>
    findNodes(
      render().tree,
      (n) =>
        typeof n.props.onClick === "function" &&
        textOf(n.children).trim() === label,
    )[0]!.props;
  return { render, controls, guest, button, settle: h.settle };
}
for (const signedIn of [true, false])
  test(
    (signedIn ? "Account" : "Guest") +
      " variant and extras match checkout pricing",
    async () => {
      const { render, controls, guest, button, settle } = setup(
        "product",
        signedIn,
      );
      assert.ok(button("Add to Cart").disabled);
      (button("Blue").onClick as () => void)();
      const options = findNodes(
        render().tree,
        (n) => n.props.type === "checkbox",
      );
      assert.ok(options[0]?.props.checked && options[0].props.disabled);
      (options[1]!.props.onChange as () => void)();
      (button("+").onClick as () => void)();
      assert.ok(button("+").disabled);
      const view = render();
      assert.ok(textOf(view.tree).includes(shared.formatZMW(131)));
      assert.deepEqual(
        view.queryCalls.find(
          (q) => q.name === "delivery.calculateDeliveryQuote",
        )?.args,
        {
          city: signedIn ? "Ndola" : "Kitwe",
          province: "Copperbelt",
          subtotal: 50,
          weightKg: 2,
        },
      );
      const db = createDb({
        users: [buyer, { _id: product.sellerId, role: "user" }],
        products: [product],
        vendorProfiles: [
          {
            _id: "vendorProfiles|s",
            ownerUserId: product.sellerId,
            status: "approved",
          },
        ],
        cartItems: [],
      });
      const ctx = createCtx(db, "buyer");
      controls.mutations["cart.addToCart"] = (args) =>
        invokeFakeFunction(addToCart, ctx, args);
      (button("Add to Cart").onClick as () => void)();
      await settle();
      const line = signedIn ? db.tables.cartItems?.[0] : guest[0];
      assert.ok(line);
      assert.deepEqual(line.selectedAddOns, [
        { name: "Cable", price: 2 },
        { name: "Wrap", price: 3.5, description: "Paper" },
      ]);
      const quote = resolveLinePricing({
        ...line,
        product,
        allowReservedStock: false,
      });
      assert.equal(quote.unitCents, 6550);
      assert.equal(line.customizationKey, quote.customizationKey);
      const cart = signedIn
        ? await invokeFakeFunction(getCart, ctx, {})
        : shared.calculateGuestCartSummary(guest);
      assert.equal((cart as { subtotal: number }).subtotal, 131);
    },
  );
test("views require staff or ownership and reviews fail independently", () => {
  const { render, controls } = setup();
  const read = () => textOf(render().tree);
  assert.doesNotMatch(read(), /91 views/);
  controls.queries["reviews.getProductReviews"] = new Error("failure");
  assert.match(read(), /Could not load reviews/);
  controls.queries["reviews.getProductReviews"] = [];
  assert.match(read(), /No reviews yet/);
  controls.auth.user = { ...buyer, role: "moderator" };
  assert.match(read(), /91 views/);
  controls.auth.isLoading = true;
  assert.doesNotMatch(read(), /91 views/);
});
test("only ready admins can remove a seller review", async () => {
  const { render, controls } = setup("seller");
  for (const role of ["user", "moderator", "catalog_manager", "admin"]) {
    controls.auth.user = { ...buyer, role };
    assert.equal(
      textOf(render().tree).includes("Delete review"),
      role === "admin",
    );
  }
  controls.auth.isLoading = true;
  assert.doesNotMatch(textOf(render().tree), /Delete review/);
  await assert.rejects(
    invokeFakeFunction(
      deleteReview,
      createCtx(createDb({ users: [buyer] }), "buyer"),
      { reviewId: "reviews|1" },
    ),
    /Unauthorized/,
  );
});
