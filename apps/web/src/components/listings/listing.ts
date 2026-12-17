import type { FunctionArgs } from "convex/server";
import type { api } from "../../../../../convex/_generated/api";
import {
  deriveProductColor,
  materializeVariantMedia,
  reconcileVariantCombinations,
  validateVariantDraft,
  type VariantEditorState,
} from "@gettitonline/shared";
import { MIN_PRODUCT_IMAGE_COUNT, MAX_PRODUCT_IMAGE_COUNT } from "../../lib/product-image-upload";

export type ListingPayload = FunctionArgs<typeof api.products.createProduct>;
export type ListingImage = Omit<
  NonNullable<ListingPayload["imageMetadata"]>[number],
  "isPrimary" | "hasWhiteBackground"
> & { file?: File };
export const initialFields = {
  title: "",
  brand: "",
  sku: "",
  shortDescription: "",
  keyFeatures: "",
  description: "",
  price: "",
  compareAtPrice: "",
  categoryId: "",
  subcategoryId: "",
  classificationId: "",
  condition: "new" as ListingPayload["condition"],
  quantity: "1",
  lowStockThreshold: "3",
  availabilityStatus: "in_stock" as NonNullable<ListingPayload["availabilityStatus"]>,
  preorderExpectedShipDate: "",
  weightKg: "",
  lengthCm: "",
  widthCm: "",
  heightCm: "",
  countryOfOrigin: "",
  modelNumber: "",
  material: "",
  color: "",
  addOnsText: "",
  warrantyType: "seller" as NonNullable<ListingPayload["warranty"]>["type"],
  warrantyDurationDays: "",
  warrantyProvider: "",
  warrantyTerms: "",
  city: "",
  province: "",
  primaryWhiteBackground: false,
};
export type ListingState = {
  legacy?: ListingPayload["variants"];
  fields: typeof initialFields;
  images: ListingImage[];
  shippingOptions: ListingPayload["shippingOptions"];
  specifications: NonNullable<ListingPayload["specifications"]>;
  tags: string[];
  variants: VariantEditorState;
};

export const emptyListing: ListingState = {
  fields: initialFields,
  images: [],
  specifications: [],
  tags: [],
  shippingOptions: [{ name: "Standard Delivery", price: 0, estimatedDays: "3-5 days" }],
  variants: {
    attributes: [],
    existingCombinations: [],
    combinationPatches: {},
    colorMedia: {},
    combinationMedia: {},
  },
};

export function variantRows({ fields, variants }: ListingState) {
  return reconcileVariantCombinations({
    attributes: variants.attributes,
    existing: variants.existingCombinations,
    patches: variants.combinationPatches,
    baseSku: fields.sku,
    defaultPrice: Number(fields.price),
    defaultStock: Number(fields.quantity),
  });
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
const positive = (s: string) => Number.isFinite(Number(s)) && Number(s) > 0;
const whole = (s: string) => s.trim() && Number.isSafeInteger(Number(s)) && Number(s) >= 0;

function addOns(text: string) {
  return lines(text).map((line) => {
    const [name, price, ...description] = line.split("|").map((part) => part.trim());
    return {
      name,
      price: price ? Number(price) : NaN,
      description: description.join("|") || undefined,
      isRequired: false,
    };
  });
}

// Mobile requires a complete listing even when saving a draft.
export function validateListing(state: ListingState) {
  const { fields: f, images, specifications, shippingOptions, variants } = state;
  const errors: Record<string, string> = {};
  if (!f.title.trim() || f.title.trim().length > 150)
    errors.title = "Enter a title of up to 150 characters.";
  if (!f.brand.trim()) errors.brand = "Brand is required.";
  if (!f.sku.trim()) errors.sku = "SKU is required.";
  if (!f.shortDescription.trim() || f.shortDescription.trim().length > 300)
    errors.shortDescription = "Enter a short description of up to 300 characters.";
  if (!f.description.trim()) errors.description = "Full description is required.";
  const count = lines(f.keyFeatures).length;
  if (count < 3 || count > 5) errors.keyFeatures = "Add 3–5 key features.";
  if (!f.categoryId || !f.subcategoryId || !f.classificationId)
    errors.categoryId = "Choose a category, subcategory and classification.";
  if (images.length < MIN_PRODUCT_IMAGE_COUNT || images.length > MAX_PRODUCT_IMAGE_COUNT)
    errors.images = "Add 3–8 images.";
  else if (!f.primaryWhiteBackground)
    errors.images = "Confirm the primary image uses a white background.";
  if (!positive(f.price)) errors.price = "Enter a positive price.";
  if (
    f.compareAtPrice &&
    (!positive(f.compareAtPrice) || Number(f.compareAtPrice) <= Number(f.price))
  )
    errors.compareAtPrice = "Compare-at price must exceed the selling price.";
  if (!whole(f.quantity)) errors.quantity = "Enter a non-negative whole quantity.";
  if (f.lowStockThreshold && !whole(f.lowStockThreshold))
    errors.lowStockThreshold = "Enter a non-negative whole threshold.";
  if (
    f.availabilityStatus === "preorder" &&
    f.preorderExpectedShipDate &&
    !Number.isFinite(Date.parse(f.preorderExpectedShipDate))
  )
    errors.preorderExpectedShipDate = "Enter a valid ship date.";
  const dimensions = [f.lengthCm, f.widthCm, f.heightCm];
  if (dimensions.some(Boolean) && !dimensions.every(positive))
    errors.dimensions = "Enter all three dimensions greater than zero.";
  if (f.weightKg && !positive(f.weightKg)) errors.weightKg = "Enter a positive weight.";
  if (
    f.warrantyType !== "none" &&
    f.warrantyDurationDays &&
    (!whole(f.warrantyDurationDays) || !positive(f.warrantyDurationDays))
  )
    errors.warranty = "Enter a positive whole warranty duration.";
  if (specifications.some((s) => Boolean(s.key.trim()) !== Boolean(s.value.trim())))
    errors.specifications = "Complete or remove incomplete specifications.";
  if (
    !shippingOptions.length ||
    shippingOptions.some(
      (o) => !o.name.trim() || !o.estimatedDays.trim() || !Number.isFinite(o.price) || o.price < 0,
    )
  )
    errors.shipping = "Complete each shipping method, non-negative price and delivery estimate.";
  if (addOns(f.addOnsText).some((o) => !o.name || !Number.isFinite(o.price) || o.price < 0))
    errors.addOns = "Enter a name and non-negative price for each add-on.";
  if (variants.attributes.length) {
    const combinations = variantRows(state);
    const issue = validateVariantDraft({
      attributes: variants.attributes,
      combinations,
      productImages: images.map((i) => i.url),
      productSku: f.sku,
    })[0];
    if (issue) errors.variants = issue.message;
    else if (
      [variants.colorMedia, variants.combinationMedia].some((media) =>
        Object.values(media)
          .flat()
          .some((url) => !images.some((image) => image.url === url)),
      )
    )
      errors.variants = "Choose variant photos from this listing.";
    else if (new Set(combinations.map((row) => row.id)).size !== combinations.length)
      errors.variants = "Choose distinct variant names and values to avoid duplicate IDs.";
  }
  return errors;
}

export function buildListingPayload(
  state: ListingState,
  status: "draft" | "pending_review",
  uploaded = new Map<string, string>(),
): ListingPayload {
  const { fields: f, images, variants, specifications, shippingOptions, tags } = state;
  const resolve = (url: string) => uploaded.get(url) ?? url;
  const productImages = images.map((i) => i.url);
  const rows = variants.attributes.length
    ? materializeVariantMedia({
        colorMedia: Object.assign(Object.create(null), variants.colorMedia),
        combinationMedia: variants.combinationMedia,
        combinations: variantRows(state),
        productImages,
      })
    : [];
  const dimensions = f.lengthCm
    ? { lengthCm: Number(f.lengthCm), widthCm: Number(f.widthCm), heightCm: Number(f.heightCm) }
    : undefined;
  const weightKg = Number(f.weightKg) || undefined;
  const isPreorder = f.availabilityStatus === "preorder";
  return {
    status,
    title: f.title.trim(),
    brand: f.brand.trim(),
    sku: f.sku.trim(),
    shortDescription: f.shortDescription.trim(),
    description: f.description.trim(),
    keyFeatures: lines(f.keyFeatures),
    categoryId: f.categoryId as ListingPayload["categoryId"],
    subcategoryId: f.subcategoryId as ListingPayload["categoryId"],
    classificationId: f.classificationId as ListingPayload["categoryId"],
    images: productImages.map(resolve),
    imageMetadata: images.map(({ url, width, height, sizeBytes, mimeType }, index) => ({
      url: resolve(url),
      width,
      height,
      sizeBytes,
      mimeType,
      isPrimary: index === 0,
      hasWhiteBackground: index === 0 ? f.primaryWhiteBackground : undefined,
    })),
    condition: f.condition,
    price: Number(f.price),
    compareAtPrice: Number(f.compareAtPrice) || undefined,
    quantity: Number(f.quantity),
    lowStockThreshold: f.lowStockThreshold ? Number(f.lowStockThreshold) : undefined,
    availabilityStatus: f.availabilityStatus,
    preorder: {
      isPreorder,
      expectedShipDate:
        isPreorder && f.preorderExpectedShipDate
          ? Date.parse(f.preorderExpectedShipDate)
          : undefined,
    },
    variantAttributes: variants.attributes.length ? variants.attributes : undefined,
    variantCombinations: rows.length
      ? rows.map((row) => ({
          ...row,
          primaryImage: row.primaryImage ? resolve(row.primaryImage) : undefined,
          galleryImages: row.galleryImages?.map(resolve),
        }))
      : undefined,
    addOns: addOns(f.addOnsText),
    dimensions,
    packageDimensions: dimensions,
    weightKg,
    packageWeightKg: weightKg,
    warranty:
      f.warrantyType === "none"
        ? { type: "none" }
        : {
            type: f.warrantyType,
            durationDays: Number(f.warrantyDurationDays) || undefined,
            provider: f.warrantyProvider.trim() || undefined,
            terms: f.warrantyTerms.trim() || undefined,
          },
    countryOfOrigin: f.countryOfOrigin.trim() || undefined,
    modelNumber: f.modelNumber.trim() || undefined,
    material: f.material.trim() || undefined,
    color: deriveProductColor(variants.attributes, f.color),
    specifications: specifications
      .filter((s) => s.key.trim())
      .map((s) => ({ key: s.key.trim(), value: s.value.trim() })),
    tags: tags.length ? tags : undefined,
    location:
      f.city.trim() || f.province.trim()
        ? { city: f.city.trim(), province: f.province.trim() }
        : undefined,
    shippingOptions: shippingOptions.map((o) => ({
      ...o,
      name: o.name.trim(),
      estimatedDays: o.estimatedDays.trim(),
    })),
  };
}
