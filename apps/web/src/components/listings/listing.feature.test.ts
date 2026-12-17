import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as shared from "@gettitonline/shared";
import { createProduct } from "../../../../../convex/products";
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
