"use client";

import { Suspense } from "react";
import { Discovery } from "@/components/product/Discovery";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Skeleton } from "@/components/ui/skeleton";
import { ROUTES } from "@/lib/constants";

export default function SearchPage() {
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
            <BreadcrumbPage>Search</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className="mb-4 text-2xl font-bold">Search Products</h1>
      <Suspense fallback={<SearchPageSkeleton />}><Discovery search /></Suspense>
    </div>
  );
}

function SearchPageSkeleton() {
  return (
    <div className="container py-6">
      <Skeleton className="mb-6 h-4 w-32" />
      <Skeleton className="mb-4 h-8 w-64" />
      <Skeleton className="mb-8 h-12 w-full max-w-xl" />
      <div className="flex flex-col gap-6 lg:flex-row">
        <aside className="w-full lg:w-64 lg:shrink-0">
          <Skeleton className="h-64 w-full" />
        </aside>
        <main className="flex-1">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-80 w-full rounded-lg" />
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
