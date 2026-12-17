import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "../../../../../convex/_generated/api";
import { createVariantEditorState, findRemovedStockedCombinations } from "@gettitonline/shared";
import {
  buildListingPayload,
  initialFields,
  variantRows,
  type ListingPayload,
  type ListingState,
} from "./listing";
import { canManageCatalog, canManageListings } from "../../lib/roles";
import type { AccountUser } from "../../hooks/useAccountAccess";

export type Product = NonNullable<FunctionReturnType<typeof api.products.getProduct>>;
type Update = FunctionArgs<typeof api.products.updateProduct>;

export function canEditListing(user: AccountUser, product: Product) {
  if (user.isBanned || user.role === "moderator") return false;
  if (canManageCatalog(user.role)) return !!product.seller?.isCompanyStore;
  return (
    product.sellerId === user._id && canManageListings(user.role, product.seller?.vendorStatus)
  );
}

export function loadListing(p: Product): ListingState {
  const dimensions = p.dimensions ?? p.packageDimensions;
  const date = p.preorder?.expectedShipDate;
  const primary = p.imageMetadata?.find((i) => i.url === p.images[0]);
  return {
    fields: {
      ...initialFields,
      title: p.title,
      brand: p.brand ?? "",
      sku: p.sku ?? "",
      description: p.description,
      shortDescription: p.shortDescription ?? "",
      keyFeatures: p.keyFeatures?.join("\n") ?? "",
      categoryId: p.categoryId,
      subcategoryId: p.subcategoryId ?? "",
      classificationId: p.classificationId ?? "",
      condition: p.condition,
      price: String(p.price),
      compareAtPrice: String(p.compareAtPrice ?? ""),
      quantity: p.variantCombinations?.length ? "0" : String(p.quantity),
      lowStockThreshold: String(p.lowStockThreshold ?? ""),
      availabilityStatus: p.preorder?.isPreorder
        ? "preorder"
        : (p.availabilityStatus ?? "in_stock"),
      preorderExpectedShipDate: date == null ? "" : new Date(date).toISOString().slice(0, 10),
      weightKg: String(p.weightKg ?? p.packageWeightKg ?? ""),
      lengthCm: String(dimensions?.lengthCm ?? ""),
      widthCm: String(dimensions?.widthCm ?? ""),
      heightCm: String(dimensions?.heightCm ?? ""),
      countryOfOrigin: p.countryOfOrigin ?? "",
      modelNumber: p.modelNumber ?? "",
      material: p.material ?? "",
      color: p.color ?? "",
      addOnsText:
        p.addOns
          ?.map((a) => [a.name, a.price, a.description].filter((v) => v != null).join(" | "))
          .join("\n") ?? "",
      warrantyType: p.warranty?.type ?? "none",
      warrantyDurationDays: String(p.warranty?.durationDays ?? ""),
      warrantyProvider: p.warranty?.provider ?? "",
      warrantyTerms: p.warranty?.terms ?? "",
      city: p.location?.city ?? "",
      province: p.location?.province ?? "",
      primaryWhiteBackground: primary?.hasWhiteBackground ?? false,
    },
    images: p.images.map((url) => ({ ...p.imageMetadata?.find((i) => i.url === url), url })),
    shippingOptions: p.shippingOptions,
    tags: p.tags ?? [],
    specifications: p.specifications ?? [],
    variants: createVariantEditorState({
      attributes: p.variantAttributes,
      combinations: p.variantCombinations,
    }),
    legacy: p.variants,
  };
}

export function editIssues(initial: ListingState, state: ListingState) {
  const before = initial.fields,
    after = state.fields;
  const errors: Record<string, string> = {};
  for (const [key, label] of [
    ["compareAtPrice", "Compare-at price"],
    ["weightKg", "Weight"],
    ["lowStockThreshold", "Low-stock threshold"],
    ["lengthCm", "Dimensions"],
    ["widthCm", "Dimensions"],
    ["heightCm", "Dimensions"],
  ] as const) {
    if (before[key] && !after[key].trim())
      errors[key.endsWith("Cm") ? "dimensions" : key] =
        label + " can be changed but cannot be removed yet.";
  }
  if ((before.city || before.province) && !after.city.trim() && !after.province.trim())
    errors.location = "Location can be changed but cannot be removed yet.";
  return errors;
}

export function confirmStockRemoval(initial: ListingState, state: ListingState) {
  const removed = findRemovedStockedCombinations(
    initial.variants.existingCombinations,
    variantRows(state),
  );
  const units = removed.reduce((total, row) => total + row.stock, 0);
  return (
    !units ||
    window.confirm(
      `Remove stocked variants? ${removed.map((r) => r.sku).join(", ")} still hold ${units} unit${units === 1 ? "" : "s"}. Saving will remove these combinations.`,
    )
  );
}

// Compare both sides through the same form serializer. Defaults and lossy display
// formats (dates, add-ons, media) must never replace untouched stored values.
export function listingUpdate(p: Product, initial: ListingState, next: ListingPayload): Update {
  const base = buildListingPayload(initial, "draft");
  const update: Update = { productId: p._id, status: next.status };
  for (const key of Object.keys(next) as (keyof ListingPayload)[]) {
    if (key === "bulkPricing" || key === "manufacturerPartNumber" || key === "variants") continue;
    if (key === "status" || JSON.stringify(base[key]) === JSON.stringify(next[key])) continue;
    const value =
      next[key] ?? (Array.isArray(base[key]) ? [] : typeof base[key] === "string" ? "" : undefined);
    if (value === undefined)
      throw new Error("This field can be changed but cannot be removed yet.");
    Object.assign(update, { [key]: value });
  }
  if (update.imageMetadata) {
    for (const image of update.imageMetadata) {
      const existing = p.imageMetadata?.find((i) => i.url === image.url);
      if (!image.isPrimary && existing) image.hasWhiteBackground = existing.hasWhiteBackground;
    }
  }
  if (update.preorder?.isPreorder && p.preorder?.depositPercent != null)
    update.preorder.depositPercent = p.preorder.depositPercent;
  if (update.addOns) {
    for (const item of update.addOns)
      item.isRequired = p.addOns?.find((a) => a.name === item.name)?.isRequired ?? false;
  }
  if (update.variantAttributes && !update.variantAttributes.length) update.quantity = next.quantity;
  return update;
}
