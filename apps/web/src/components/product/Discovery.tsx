"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImageSearch } from "@/components/ai/ImageSearch";
import { CONDITION_DISPLAY_NAMES, ZAMBIAN_PROVINCES } from "@/lib/constants";
import { delivery, filterParams, filterProducts, limit, readFilters, sorts } from "@/lib/discovery";
import { ProductGrid } from "./ProductGrid";

function Choice({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value?: string;
  options: Record<string, string>;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {label}
      <select className="h-9 w-full rounded-md border bg-background px-2" name={name} defaultValue={value ?? ""}>
        {Object.entries(options).map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Discovery({ search = false, products }: { search?: boolean; products?: Doc<"products">[] }) {
  const params = useSearchParams().toString();
  const [reset, setReset] = useState(0);
  return (
    <Results
      key={JSON.stringify([params, reset])}
      clear={() => setReset((n) => n + 1)}
      params={params}
      search={search}
      products={products}
    />
  );
}

function Results({
  clear,
  params,
  search,
  products,
}: {
  clear: () => void;
  params: string;
  search: boolean;
  products?: Doc<"products">[];
}) {
  const router = useRouter();
  const path = usePathname();
  const f = readFilters(new URLSearchParams(params));
  const [draft, setDraft] = useState(f.q);
  const [compact, setCompact] = useState(false);
  const text = useQuery(
    api.products.searchProducts,
    search && f.q && !f.invalid
      ? {
          query: f.q,
          condition: f.condition,
          minPrice: f.minPrice,
          maxPrice: f.maxPrice,
          limit,
        }
      : "skip",
  );
  const brand = useQuery(
    api.products.getProductsByBrand,
    search && !f.q && f.brand && !f.invalid ? { brand: f.brand, limit } : "skip",
  );
  const rows = search ? (f.q ? text : brand) : products;
  const matches = rows && filterProducts(rows, f);
  return (
    <>
      <form
        className="mb-6 grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          router.push(path + "?" + filterParams(new FormData(event.currentTarget)));
        }}
      >
        {search && (
          <div className="relative col-span-full">
            <Input
              type="search"
              name="q"
              aria-label="Search for products"
              placeholder="Search for products..."
              className="h-12 pr-14"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <ImageSearch key={draft} params={params} />
          </div>
        )}
        <Choice name="sort" label="Sort by" options={sorts} value={f.sort} />
        <Choice
          name="condition"
          label="Condition"
          options={{ "": "All conditions", ...CONDITION_DISPLAY_NAMES }}
          value={f.condition}
        />
        <Choice
          name="delivery"
          label="Delivery"
          options={{ "": "All delivery", ...delivery }}
          value={f.delivery}
        />
        <Choice
          name="province"
          label="Province"
          options={{
            "": "All provinces",
            ...Object.fromEntries(ZAMBIAN_PROVINCES.map((p) => [p, p])),
          }}
          value={f.province}
        />
        <label className="grid gap-1 text-sm">
          Brand
          <Input name="brand" defaultValue={f.brand} />
        </label>
        <label className="grid gap-1 text-sm">
          Min price (K)
          <Input type="number" min="0" step="any" name="min" defaultValue={f.minPrice} />
        </label>
        <label className="grid gap-1 text-sm">
          Max price (K)
          <Input type="number" min="0" step="any" name="max" defaultValue={f.maxPrice} />
        </label>
        <div className="flex items-end gap-2">
          <Button className="flex-1">{search ? "Search" : "Apply"}</Button>
          <Button type="button" variant="outline" onClick={() => (params ? router.push(path) : clear())}>
            Clear
          </Button>
        </div>
      </form>
      {f.invalid ? (
        <p role="alert">Minimum price cannot exceed maximum price.</p>
      ) : search && !f.q && !f.brand ? (
        <p>Enter a search term or an exact brand, or search by image.</p>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
            <p role="status">
              {matches ? `${matches.length} of ${rows?.length} loaded` : "Loading…"} · Filters and sorting cover up
              to {limit} loaded products only.
              {search && !f.q && " Brand-only searches require an exact brand."}
              {f.sort === "best_rated" && " Product ratings unavailable. Showing server order."}
            </p>
            <Button
              variant="outline"
              size="sm"
              className="hidden md:inline-flex"
              onClick={() => setCompact(!compact)}
            >
              {compact ? "Three columns" : "Two columns"}
            </Button>
          </div>
          <ProductGrid
            products={matches}
            columns={compact ? 2 : 3}
            emptyMessage="No matches among loaded products"
          />
        </>
      )}
    </>
  );
}
