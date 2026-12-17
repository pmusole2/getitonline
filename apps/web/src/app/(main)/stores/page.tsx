"use client";

import Link from "next/link";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { ROUTES } from "@/lib/constants";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export default function StoresPage() {
  const stores = useQuery(api.vendors.listPublicStorefronts, {});
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = stores?.filter((store) =>
    [store.displayName, store.description].some((value) =>
      value.toLowerCase().includes(query),
    ),
  );

  return (
    <div className="container space-y-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Stores</h1>
          <p className="text-muted-foreground">
            Official and approved storefronts
          </p>
        </div>
        <Input
          className="sm:max-w-sm"
          type="search"
          aria-label="Search stores"
          placeholder="Search names and descriptions"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {!matches ? (
        <Skeleton className="h-48" />
      ) : !matches.length ? (
        <p role="status">
          {query ? "No stores match your search." : "No stores available yet."}
        </p>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {matches.map((store) => (
            <Link
              key={store.sellerId}
              href={ROUTES.SELLER(store.sellerId)}
              className="rounded-xl"
            >
              <Card className="h-full gap-4 px-5 transition-colors hover:border-primary">
                <div className="flex items-center gap-3">
                  <Avatar className="size-14">
                    <AvatarImage src={store.logoUrl} alt="" />
                    <AvatarFallback>
                      {store.displayName.slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <Badge
                      variant={store.isCompanyStore ? "default" : "secondary"}
                    >
                      {store.isCompanyStore
                        ? "Official Store"
                        : "Approved Vendor"}
                    </Badge>
                    <h2 className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">
                      {store.displayName}
                    </h2>
                  </div>
                </div>
                <p className="line-clamp-3 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {store.description}
                </p>
                <div className="mt-auto flex gap-4 border-t pt-3 text-sm">
                  <span>
                    {store.rating ? store.rating.toFixed(1) + " rating" : "New"}
                  </span>
                  <span>{store.totalSales} sales</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
