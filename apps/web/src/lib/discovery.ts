import type { Doc } from "../../../../convex/_generated/dataModel";
import { CONDITION_DISPLAY_NAMES, ZAMBIAN_PROVINCES } from "./constants";

export const sorts = {
  newest: "Newest First",
  relevance: "Relevance",
  oldest: "Oldest First",
  price_asc: "Price: Low to High",
  price_desc: "Price: High to Low",
  popular: "Popular",
  best_rated: "Best Rated",
};
export const delivery = { free: "Free delivery", paid: "Paid delivery" };
export const limit = 50;
type Product = Doc<"products">;
function price(raw: string) {
  return /^(?:\d+\.?\d*|\.\d+)$/.test(raw) && Number(raw) <= Number.MAX_SAFE_INTEGER ? Number(raw) : undefined;
}
export function readFilters(params: Pick<URLSearchParams, "get">) {
  const get = (name: string) => params.get(name)?.trim() ?? "";
  const condition = get("condition") as Product["condition"];
  const sort = get("sort") as keyof typeof sorts;
  const minPrice = price(get("min"));
  const maxPrice = price(get("max"));
  return {
    q: get("q"),
    brand: get("brand"),
    condition: Object.hasOwn(CONDITION_DISPLAY_NAMES, condition) ? condition : undefined,
    sort: Object.hasOwn(sorts, sort) ? sort : ("newest" as const),
    delivery: Object.hasOwn(delivery, get("delivery")) ? get("delivery") : "",
    province: ZAMBIAN_PROVINCES.find((p) => p === get("province")),
    minPrice,
    maxPrice,
    invalid: minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice,
  };
}
export function filterParams(entries: Iterable<[string, FormDataEntryValue]>) {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (typeof value === "string" && value.trim()) params.set(key, value.trim());
  }
  return params.toString();
}
type Listing = Pick<
  Product,
  "price" | "views" | "brand" | "createdAt" | "condition" | "location" | "shippingOptions"
>;
export function filterProducts<T extends Listing>(rows: T[], f: ReturnType<typeof readFilters>) {
  const items = rows.filter(
    (p) =>
      (!f.brand || p.brand?.toLowerCase().includes(f.brand.toLowerCase())) &&
      (!f.condition || f.condition === p.condition) &&
      (!f.province || f.province === p.location?.province) &&
      (f.minPrice === undefined || p.price >= f.minPrice) &&
      (f.maxPrice === undefined || p.price <= f.maxPrice) &&
      (!f.delivery || p.shippingOptions?.some((o) => (f.delivery === "free" ? o.price === 0 : o.price > 0))),
  );
  switch (f.sort) {
    case "newest":
      return items.sort((a, b) => b.createdAt - a.createdAt);
    case "oldest":
      return items.sort((a, b) => a.createdAt - b.createdAt);
    case "popular":
      return items.sort((a, b) => b.views - a.views);
    case "price_asc":
      return items.sort((a, b) => a.price - b.price);
    case "price_desc":
      return items.sort((a, b) => b.price - a.price);
    default:
      return items;
  }
}
