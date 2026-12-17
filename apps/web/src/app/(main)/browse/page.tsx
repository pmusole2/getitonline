"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../../../../convex/_generated/api";
import { Discovery } from "@/components/product/Discovery";
import { limit } from "@/lib/discovery";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { ChevronRight, Car, Laptop, Wrench, Package } from "lucide-react";
import { ROUTES } from "@/lib/constants";

const categoryIcons: Record<string, React.ElementType> = {
  "auto-parts": Car,
  "car-accessories": Wrench,
  "tech-electronics": Laptop,
  "general": Package,
};

export default function BrowsePage() {
  // Get categories
  const categories = useQuery(api.categories.getParentCategories);

  // Get products with filters
  const products = useQuery(api.products.getRecentProducts, { limit });

  return (
    <div className="container py-6">
      {/* Breadcrumb */}
      <Breadcrumb className="mb-6">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink href={ROUTES.HOME}>Home</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Browse</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Sidebar */}
        <aside className="w-full lg:w-64 lg:shrink-0">
          {/* Categories */}
          <div className="mb-6">
            <h2 className="mb-4 text-lg font-semibold">Categories</h2>
            {categories === undefined ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 w-full" />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {categories.map((category) => {
                  const Icon = categoryIcons[category.slug] || Package;
                  return (
                    <Link key={category._id} href={ROUTES.CATEGORY(category.slug)}>
                      <Card className="transition-colors hover:bg-muted/50">
                        <CardContent className="flex items-center gap-3 p-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
                            <Icon className="h-5 w-5 text-primary" />
                          </div>
                          <div>
                            <p className="font-medium">{category.name}</p>
                            <p className="text-xs text-muted-foreground">
                              Browse products
                            </p>
                          </div>
                          <ChevronRight className="ml-auto h-4 w-4 text-muted-foreground" />
                        </CardContent>
                      </Card>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

        </aside>
        <main className="min-w-0 flex-1">
          <h1 className="mb-4 text-2xl font-bold">Recent Products</h1>
          <Suspense fallback={<Skeleton className="h-36" />}>
            <Discovery products={products} />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
