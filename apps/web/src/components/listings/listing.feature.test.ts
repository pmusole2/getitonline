import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as shared from "@gettitonline/shared";
import {
  createProduct,
  updateProduct,
  submitForReview,
  deleteProduct,
} from "../../../../../convex/products";
import { validateArgs } from "../../../../../tests/support/convexFakeActionCtx";
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
} from "../../../../../tests/support/componentHarness";
import {
  buildListingPayload,
  emptyListing,
  validateListing,
  type ListingState,
  type ListingPayload,
} from "./listing";
import { loadListing, listingUpdate, editIssues, type Product } from "./editListing";
import { createCtx, createDb, handlerOf } from "../../../../../tests/support/convexFakeDb";
import * as images from "../../lib/product-image-upload";

function full(): ListingState {
  return {
    fields: {
      ...emptyListing.fields,
      title: "Bag",
      brand: "Local",
      sku: "BAG",
      shortDescription: "Travel bag",
      description: "Handmade.",
      categoryId: "categories|1",
      subcategoryId: "categories|2",
      classificationId: "categories|3",
      price: "24",
      compareAtPrice: "30",
      quantity: "0",
      primaryWhiteBackground: true,
      keyFeatures: "Zip\nStrap\nLining",
      availabilityStatus: "preorder",
      preorderExpectedShipDate: "2027-01-02",
      weightKg: "2",
      lengthCm: "10",
      widthCm: "20",
      heightCm: "30",
      color: "Blue",
      material: "Canvas",
      countryOfOrigin: "Zambia",
      modelNumber: "B1",
      warrantyDurationDays: "30",
      warrantyProvider: "Local",
      warrantyTerms: "Repairs",
      city: "Lusaka",
      province: "Lusaka",
      addOnsText: "Wrap | 5 | Paper\nCard | 0",
    },
    images: ["a", "b", "c"].map((url) => ({
      url,
      width: 1200,
      height: 1100,
      sizeBytes: 40000,
      mimeType: "image/png",
    })),
    tags: ["travel"],
    specifications: [{ key: "Size", value: "Small" }],
    shippingOptions: [
      ...emptyListing.shippingOptions,
      { name: "Express", price: 10, estimatedDays: "1 day" },
    ],
    variants: {
      ...emptyListing.variants,
      attributes: [{ name: "Color", values: ["Red", "Green"] }],
      colorMedia: { red: ["a", "b"] },
      combinationMedia: { "color=green": ["c"] },
      combinationPatches: { "color=red": { price: 26, stock: 3, status: "active", sku: "RED" } },
    },
  };
}

test("complete listing satisfies the registered createProduct validator and preserves mobile and web fields", () => {
  const state = full();
  assert.deepEqual(validateListing(state), {});
  const payload = buildListingPayload(state, "pending_review", new Map([["a", "uploaded"]]));
  const checked = validateArgs(createProduct, payload, "createProduct");
  assert.deepEqual(checked, {
    title: "Bag",
    brand: "Local",
    sku: "BAG",
    shortDescription: "Travel bag",
    description: "Handmade.",
    keyFeatures: ["Zip", "Strap", "Lining"],
    categoryId: "categories|1",
    subcategoryId: "categories|2",
    classificationId: "categories|3",
    condition: "new",
    quantity: 0,
    lowStockThreshold: 3,
    price: 24,
    compareAtPrice: 30,
    status: "pending_review",
    availabilityStatus: "preorder",
    preorder: { isPreorder: true, expectedShipDate: Date.parse("2027-01-02") },
    images: ["uploaded", "b", "c"],
    imageMetadata: state.images.map((i, index) => ({
      ...i,
      isPrimary: index === 0,
      ...(index === 0 ? { url: "uploaded", hasWhiteBackground: true } : {}),
    })),
    variantAttributes: state.variants.attributes,
    variantCombinations: [
      {
        id: "variant-color-red",
        attributes: [{ name: "Color", value: "Red" }],
        sku: "RED",
        price: 26,
        stock: 3,
        status: "active",
        primaryImage: "uploaded",
        galleryImages: ["b"],
      },
      {
        id: "variant-color-green",
        attributes: [{ name: "Color", value: "Green" }],
        sku: "BAG-GREEN",
        price: 24,
        stock: 0,
        status: "out_of_stock",
        primaryImage: "c",
      },
    ],
    addOns: [
      { name: "Wrap", price: 5, description: "Paper", isRequired: false },
      { name: "Card", price: 0, isRequired: false },
    ],
    dimensions: { lengthCm: 10, widthCm: 20, heightCm: 30 },
    packageDimensions: { lengthCm: 10, widthCm: 20, heightCm: 30 },
    weightKg: 2,
    packageWeightKg: 2,
    color: "Red, Green",
    material: "Canvas",
    countryOfOrigin: "Zambia",
    modelNumber: "B1",
    warranty: { type: "seller", durationDays: 30, provider: "Local", terms: "Repairs" },
    location: { city: "Lusaka", province: "Lusaka" },
    shippingOptions: state.shippingOptions,
    tags: state.tags,
    specifications: state.specifications,
  });
});

test("stored variant identities, overrides and galleries survive a draft round trip", () => {
  const state = full();
  const original = buildListingPayload(state, "draft");
  state.variants = shared.createVariantEditorState({
    attributes: original.variantAttributes,
    combinations: original.variantCombinations,
  });
  assert.deepEqual(buildListingPayload(state, "draft"), original);
});

function render(initial: ListingState) {
  const controls = createControls();
  controls.queries = {
    "categories.getCategoriesTree": [
      {
        _id: "categories|1",
        name: "Bags",
        subcategories: [
          {
            _id: "categories|2",
            name: "Travel",
            classifications: [{ _id: "categories|3", name: "Small" }],
          },
        ],
      },
    ],
  };
  const saves: ListingPayload[] = [];
  let uploads = 0;
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const harness = createHarness({
    controls,
    aliases: { "@/": src },
    packages: { "@gettitonline/shared": shared, sonner: { toast: { error: () => {} } } },
    files: {
      [src + "hooks/useStorageUpload.ts"]: {
        useStorageUpload: () => async () => ({ status: "uploaded", url: "stored" + ++uploads }),
      },
    },
  });
  const { tree } = harness.render(
    harness.load(src + "components/listings/ListingForm.tsx").ListingForm,
    {
      initial,
      heading: "Create",
      onSave: async (p: ListingPayload) => {
        saves.push(p);
      },
    },
  );
  function click(label: string) {
    const button = findNodes(
      tree,
      (n) => typeof n.props.onClick === "function" && textOf(n.children) === label,
    )[0];
    assert.equal(button.props.disabled, false);
    return (button.props.onClick as () => Promise<void>)();
  }
  return { click, saves, uploads: () => uploads };
}

test("both actions reject invalid input before touching storage or saving", async () => {
  for (const change of [
    { price: "NaN" },
    { compareAtPrice: "24" },
    { quantity: "1.5" },
    { primaryWhiteBackground: false },
    { classificationId: "categories|9" },
    { keyFeatures: "One" },
    { addOnsText: "Wrap | -1" },
    { widthCm: "" },
    { sku: "red" },
  ]) {
    const state = full();
    Object.assign(state.fields, change);
    state.images[0].file = new File([], "local.png");
    const form = render(state);
    await form.click("Publish Listing");
    await form.click("Save as Draft");
    assert.equal(form.uploads(), 0);
    assert.equal(form.saves.length, 0);
  }
});

test("double submit and competing draft action upload and create once", async () => {
  const state = full();
  state.images[0].file = new File([], "local.png");
  const form = render(state);
  await Promise.all([
    form.click("Publish Listing"),
    form.click("Publish Listing"),
    form.click("Save as Draft"),
  ]);
  assert.equal(form.uploads(), 1);
  assert.equal(form.saves.length, 1);
  assert.equal(form.saves[0].status, "pending_review");
  assert.equal(form.saves[0].variantCombinations?.[0].primaryImage, "stored1");
});

function stored() {
  const payload = buildListingPayload(full(), "draft");
  return {
    ...payload,
    _id: "products|1",
    sellerId: "users|1",
    updatedAt: 1,
    seller: { vendorStatus: "approved" },
    quantity: 3,
    variantCombinations: payload.variantCombinations?.map((row, i) => ({
      ...row,
      id: "custom" + i,
    })),
    variants: [
      {
        name: "Size",
        options: [
          { name: "Small", value: "S", quantity: 2, sku: "SM", priceDelta: 4, imageUrl: "a" },
        ],
      },
    ],
    manufacturerPartNumber: "hidden",
    bulkPricing: [{ minQuantity: 5, unitPrice: 20 }],
    preorder: {
      isPreorder: true,
      expectedShipDate: Date.parse("2027-01-02T12:30Z"),
      depositPercent: 10,
    },
    packageWeightKg: 4,
  } as Product;
}

test("full and legacy-only edits preserve stored values, clear text and arrays, and refuse unsupported removals", () => {
  for (const product of [
    stored(),
    { ...stored(), variantAttributes: undefined, variantCombinations: undefined },
  ]) {
    const initial = loadListing(product);
    assert.deepEqual(initial.legacy, product.variants);
    assert.deepEqual(initial.shippingOptions, full().shippingOptions);
    assert.deepEqual(initial.tags, full().tags);
    assert.equal(initial.fields.preorderExpectedShipDate, "2027-01-02");
    assert.deepEqual(initial.variants.existingCombinations, product.variantCombinations ?? []);
    const payload = buildListingPayload(initial, "draft");
    assert.deepEqual(listingUpdate(product, initial, payload), {
      productId: product._id,
      status: "draft",
    });
    const changed = {
      ...initial,
      tags: [],
      fields: { ...initial.fields, material: "", modelNumber: "" },
    };
    const patch = listingUpdate(product, initial, buildListingPayload(changed, "draft"));
    assert.deepEqual(validateArgs(updateProduct, patch, "updateProduct"), {
      productId: product._id,
      status: "draft",
      tags: [],
      material: "",
      modelNumber: "",
    });
    assert.deepEqual(
      Object.keys(
        editIssues(initial, {
          ...emptyListing,
          fields: { ...emptyListing.fields, lowStockThreshold: "" },
        }),
      ).sort(),
      ["compareAtPrice", "dimensions", "location", "lowStockThreshold", "weightKg"],
    );
  }
});

function editor() {
  const controls = createControls();
  const product = stored();
  controls.params = { id: product._id };
  controls.auth = { status: "ready", user: { _id: product.sellerId, role: "user" } };
  controls.queries = {
    "products.getProduct": product,
    "categories.getCategoriesTree": [
      {
        _id: "categories|1",
        name: "Bags",
        subcategories: [
          {
            _id: "categories|2",
            name: "Travel",
            classifications: [{ _id: "categories|3", name: "Small" }],
          },
        ],
      },
    ],
  };
  const src = fileURLToPath(new URL("../../", import.meta.url));
  let uploads = 0;
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    packages: {
      "@gettitonline/shared": shared,
      sonner: { toast: { success: () => {}, error: () => {} } },
    },
    files: {
      [src + "hooks/useAccountAccess.ts"]: { useAccountAccess: () => controls.auth },
      [src + "hooks/useStorageUpload.ts"]: {
        useStorageUpload: () => async () => ({ status: "uploaded", url: "new" + ++uploads }),
      },
      [src + "lib/product-image-upload.ts"]: {
        ...images,
        inspectProductImage: async () => ({ width: 1200, height: 1200 }),
      },
    },
  });
  const page = harness.load(src + "app/(main)/sell/[id]/edit/page.tsx").default;
  const render = () => harness.render(page).tree;
  const button = (label: string) =>
    findNodes(
      render(),
      (n) => typeof n.props.onClick === "function" && textOf(n.children) === label,
    )[0]?.props.onClick as () => Promise<void>;
  return {
    product,
    controls,
    render,
    button,
    uploads: () => uploads,
    writes: () => controls.calls.filter((c) => c.name.startsWith("mutation:")),
  };
}

test("editor and all three real mutation handlers deny another seller and a suspended owner", async () => {
  for (const status of ["approved", "suspended"]) {
    const { product, controls, render } = editor();
    const ownerUserId = status === "approved" ? "users|2" : product.sellerId;
    controls.auth.user = { _id: ownerUserId, role: "user" };
    controls.queries["products.getProduct"] = { ...product, seller: { vendorStatus: status } };
    assert.match(textOf(render()), /don’t have access/);
    const db = createDb({
      users: [{ _id: ownerUserId, role: "user", clerkId: "actor" }],
      vendorProfiles: [{ _id: "vendorProfiles|1", ownerUserId, status }],
      products: [product],
    });
    for (const fn of [updateProduct, submitForReview, deleteProduct])
      await assert.rejects(
        handlerOf(fn)(createCtx(db, "actor"), { productId: product._id }),
        status === "approved" ? /Unauthorized/ : /Only approved vendors/,
      );
  }
});

test("stale editor refuses queued saves and reloads the new version", async () => {
  const { product, controls, button, writes, render } = editor();
  const save = button("Save as Draft");
  controls.queries["products.getProduct"] = { ...product, updatedAt: 2, title: "Latest" };
  await save();
  assert.equal(writes().length, 0);
  await button("Reload latest version")();
  assert.ok(findNodes(render(), (n) => n.props.value === "Latest").length);
});

test("account or listing switch during upload discards the old submission", async () => {
  for (const switchUser of [true, false]) {
    const { controls, button, render, writes, uploads } = editor();
    const input = findNodes(render(), (n) => n.props.type === "file")[0];
    await (input.props.onChange as (e: unknown) => Promise<void>)({
      target: { files: [new File(["test"], "local.png", { type: "image/png" })] },
    });
    const save = button("Submit for review")();
    assert.equal(uploads(), 1);
    if (switchUser) controls.auth.user = { _id: "users|2", role: "user" };
    else controls.params.id = "products|2";
    render();
    await save;
    assert.equal(writes().length, 0);
  }
});

test("unchanged draft resubmits once without uploading or treating its own write as stale", async () => {
  const { product, controls, button, render, writes, uploads } = editor();
  const save = button("Submit for review");
  await Promise.all([save(), save()]);
  assert.deepEqual(
    writes().map((w) => w.name),
    ["mutation:products.submitForReview"],
  );
  assert.equal(uploads(), 0);
  controls.queries["products.getProduct"] = { ...product, updatedAt: 2 };
  assert.doesNotMatch(textOf(render()), /Reload latest/);
});

test("deletion requires named permanent confirmation and returns to sell", async (t) => {
  const { controls, button, writes } = editor();
  let accept = false;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      confirm: (message: string) => {
        assert.match(message, /Permanently delete “Bag”/);
        return accept;
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  await button("Delete listing")();
  assert.equal(writes().length, 0);
  accept = true;
  await button("Delete listing")();
  assert.deepEqual(
    writes().map((w) => w.name),
    ["mutation:products.deleteProduct"],
  );
  assert.deepEqual(controls.calls.at(-1), { name: "router.replace", args: ["/sell"] });
});

test("removing stocked rows requires confirmation before saving the remaining variant", async (t) => {
  const { button, render, writes } = editor();
  let accept = false;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      confirm: (message: string) => {
        assert.match(message, /RED still hold 3 units/);
        return accept;
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  const remove = findNodes(render(), (n) => n.props["aria-label"] === "Remove Color Red")[0];
  (remove.props.onClick as () => void)();
  await button("Save as Draft")();
  assert.equal(writes().length, 0);
  accept = true;
  await button("Save as Draft")();
  assert.equal(writes()[0].name, "mutation:products.updateProduct");
  const args = writes()[0].args[0] as ListingPayload;
  assert.deepEqual(
    args.variantCombinations?.map((row) => row.id),
    ["custom1"],
  );
});
