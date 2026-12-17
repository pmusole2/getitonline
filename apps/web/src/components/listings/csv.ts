import type { FunctionReturnType } from "convex/server";
import type { api } from "../../../../../convex/_generated/api";
import type { ListingPayload } from "./listing";
import { MIN_PRODUCT_IMAGE_COUNT, MAX_PRODUCT_IMAGE_COUNT } from "../../lib/product-image-upload";

export type Categories = FunctionReturnType<typeof api.categories.getCategoriesTree>;
export const maxBytes = 1024 * 1024;
export const maxRows = 100;
export const csvTemplate =
  'sku,title,brand,category,subcategory,classification,price,stock,short_description,description,key_features,condition,compare_at_price,low_stock_threshold,weight_kg,length_cm,width_cm,height_cm,warranty,country_of_origin,specifications,image_urls\nSKU-001,Example Product,Example Brand,Electronics,Phones,Smartphones,999,10,Short summary,Full description,"Feature 1|Feature 2|Feature 3|Feature 4|Feature 5",new,1199,3,1.2,20,10,5,seller:90,Zambia,"Color: Black|Material: Cotton","https://example.com/1.jpg|https://example.com/2.jpg|https://example.com/3.jpg"';

type RecordRow = { number: number; cells: string[]; errors: string[] };
export type PreviewRow = Omit<RecordRow, "cells"> & {
  sku: string;
  title: string;
  price: string;
  stock: string;
  draft?: ListingPayload;
};
type Preview = { rows: PreviewRow[]; error?: string };

function records(input: string) {
  const rows: RecordRow[] = [];
  let cells: string[] = [],
    errors: string[] = [];
  let field = "",
    quoted = false,
    closed = false,
    number = 1;
  for (let i = 0; i <= input.length; i++) {
    const c = input[i];
    if (quoted && c !== undefined) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === "," || c === "\r" || c === "\n" || c === undefined) {
      if (quoted) errors.push("Unclosed quote");
      cells.push(field.trim());
      field = "";
      closed = false;
      if (c === ",") continue;
      if (c === "\r" && input[i + 1] === "\n") i++;
      if (cells.some(Boolean) || errors.length || cells.length > 1) {
        rows.push({ number, cells, errors });
        if (rows.length > maxRows + 1) break;
      }
      number++;
      cells = [];
      errors = [];
    } else if (c === '"' && !closed && !field.trim()) {
      quoted = true;
    } else {
      if ((c === '"' || (closed && c.trim())) && !errors.length) errors.push("Invalid quoting");
      field += c;
    }
  }
  return rows;
}

function imageUrl(value: string) {
  try {
    if (/[\\\r\n\t]/.test(value)) return;
    const explicit = /^[a-z][\w+.-]*:/i.test(value);
    if (explicit && !/^https?:\/\//i.test(value)) return;
    return new URL(explicit ? value : "https://" + value).toString();
  } catch {
    return;
  }
}

const pipe = (value = "") =>
  value
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);

export function previewCsv(input: string, categories: Categories): Preview {
  if (new TextEncoder().encode(input).length > maxBytes) return { rows: [], error: "CSV exceeds 1 MiB." };
  const [header, ...data] = records(input.replace(/^\uFEFF/, ""));
  if (!header) return { rows: [], error: "Paste a header and at least one product." };
  if (data.length > maxRows) return { rows: [], error: "Too many products (maximum 100)." };
  const headers = header.cells.map((s) => s.toLowerCase().replace(/\s+/g, "_"));
  const required =
    "sku title brand category subcategory classification price stock short_description description key_features image_urls";
  const supported = [...csvTemplate.split("\n")[0].split(","), "delivery_fee", "delivery_name", "delivery_eta"];
  const unknown = headers.filter((key) => key && !supported.includes(key));
  if (unknown.length) header.errors.push("Unknown columns: " + unknown.join(", "));
  const missing = required.split(" ").filter((key) => !headers.includes(key));
  if (missing.length) header.errors.push("Missing columns: " + missing.join(", "));
  if (new Set(headers).size !== headers.length) header.errors.push("Duplicate headers");
  if (headers.includes("")) header.errors.push("Empty header");
  if (header.errors.length) return { rows: [], error: "Row " + header.number + ": " + header.errors.join(". ") };
  if (!data.length) return { rows: [], error: "Add at least one product." };

  const seen = new Map<string, PreviewRow>();
  const rows = data.map((record): PreviewRow => {
    const { cells, errors } = record;
    if (cells.length > headers.length) errors.push("More cells than columns");
    const r = Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""]));
    const row: PreviewRow = { number: record.number, errors, sku: r.sku, title: r.title, price: r.price, stock: r.stock };
    const key = r.sku.toUpperCase();
    const previous = seen.get(key);
    if (key && previous) {
      if (!previous.errors.includes("Duplicate SKU")) previous.errors.push("Duplicate SKU");
      errors.push("Duplicate SKU");
    }
    seen.set(key, row);
    for (const name of ["sku", "title", "brand", "short_description", "description"]) {
      if (!r[name]) errors.push("Missing " + name);
    }
    if (r.title.length > 150) errors.push("Title exceeds 150 characters");
    if (r.short_description.length > 300) errors.push("Short description exceeds 300 characters");

    function numeric(name: string, whole = false, allowZero = whole) {
      const s = r[name] || "";
      const n = Number(s);
      const valid = whole ? /^\d+$/.test(s) && Number.isSafeInteger(n) : /^(?:\d+\.?\d*|\.\d+)$/.test(s) && Number.isFinite(n);
      if (!valid || (!allowZero && !n)) errors.push("Invalid " + name);
      return n;
    }
    const price = numeric("price"),
      quantity = numeric("stock", true);
    const compareAtPrice = r.compare_at_price ? numeric("compare_at_price") : undefined;
    if (compareAtPrice !== undefined && compareAtPrice <= price) errors.push("Compare-at price must exceed price");
    const lowStockThreshold = r.low_stock_threshold ? numeric("low_stock_threshold", true) : 3;
    const weightKg = r.weight_kg ? numeric("weight_kg") : undefined;
    const dimensions =
      r.length_cm || r.width_cm || r.height_cm
        ? {
            lengthCm: numeric("length_cm"),
            widthCm: numeric("width_cm"),
            heightCm: numeric("height_cm"),
          }
        : undefined;
    const fee = r.delivery_fee ? numeric("delivery_fee", false, true) : 0;
    const condition = (r.condition || "new").toLowerCase();
    if (!["new", "like_new", "good", "fair"].includes(condition)) errors.push("Invalid condition");
    const [type, days, provider, terms, ...extra] = (r.warranty ?? "seller:90").split(":").map((s) => s.trim());
    if (
      (r.warranty && !["seller", "manufacturer", "none"].includes(type)) ||
      extra.length ||
      (days && (!/^\d+$/.test(days) || !Number.isSafeInteger(+days) || !+days)) ||
      (type === "none" && (days || provider || terms))
    )
      errors.push("Invalid warranty");

    const images = pipe(r.image_urls).map((s, i) => {
      const url = imageUrl(s);
      if (!url) errors.push("Invalid image URL " + (i + 1));
      return url ?? s;
    });
    if (images.length < MIN_PRODUCT_IMAGE_COUNT || images.length > MAX_PRODUCT_IMAGE_COUNT) errors.push("Use 3–8 images");
    const keyFeatures = pipe(r.key_features);
    if (keyFeatures.length < 5 || keyFeatures.length > 10) errors.push("Use 5–10 features");
    const specifications = pipe(r.specifications).map((item) => {
      const [key, ...rest] = item.split(":");
      const value = rest.join(":").trim();
      if (!key.trim() || !value) errors.push("Use key: value for specifications");
      return { key: key.trim(), value };
    });
    const matches = (s: string) => (c: { _id: string; name: string; slug: string }) =>
      !!s && (c._id === s || [c.name, c.slug].some((v) => v.trim().toLowerCase() === s.toLowerCase()));
    const parent = categories.find(matches(r.category));
    const child = parent?.subcategories.find(matches(r.subcategory));
    const leaf = child?.classifications.find(matches(r.classification));
    if (!parent || !child || !leaf) {
      errors.push("Match category, subcategory and classification by name, slug or ID");
      return row;
    }
    if (!errors.length)
      row.draft = {
        status: "draft",
        sku: r.sku,
        title: r.title,
        brand: r.brand,
        description: r.description,
        shortDescription: r.short_description,
        keyFeatures,
        price,
        quantity,
        compareAtPrice,
        lowStockThreshold,
        categoryId: parent._id,
        subcategoryId: child._id,
        classificationId: leaf._id,
        condition: condition as ListingPayload["condition"],
        dimensions,
        weightKg,
        warranty: {
          type: (type || "seller") as NonNullable<ListingPayload["warranty"]>["type"],
          durationDays: days ? +days : undefined,
          provider: provider || undefined,
          terms: terms || undefined,
        },
        countryOfOrigin: r.country_of_origin || undefined,
        specifications: specifications.length ? specifications : undefined,
        images,
        imageMetadata: images.map((url, i) => ({ url, isPrimary: !i, hasWhiteBackground: !i })),
        availabilityStatus: quantity ? "in_stock" : "out_of_stock",
        shippingOptions: [{ name: r.delivery_name || "Standard Delivery", price: fee, estimatedDays: r.delivery_eta || "3-5 days" }],
      };
    return row;
  });
  return { rows };
}
