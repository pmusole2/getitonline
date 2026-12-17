"use client";

import { useEffect, Suspense } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../../../../convex/_generated/api";
import { Discovery } from "@/components/product/Discovery";
import { limit } from "@/lib/discovery";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { ROUTES } from "@/lib/constants";
import { useAuth } from "@/hooks/useAuth";
import { useBehaviorEventSubject } from "@/hooks/useBehaviorEventSubject";

export default function CategoryPage() {
  const params = useParams();
  const slug = params.slug as string;
  const auth = useAuth();
  const behaviorSubject = useBehaviorEventSubject(auth);

  // Get category by slug
  const category = useQuery(api.categories.getCategoryBySlug, { slug });

  // Get subcategories
  const subcategories = useQuery(
    api.categories.getSubcategories,
    category?._id ? { parentId: category._id } : "skip",
  );

  // Get products in category
  const level = category?.level ?? (category?.parentId ? "l2" : "l1");
  const sub = useQuery(
    api.products.getProductsBySubcategory,
    category && level === "l2"
      ? { subcategoryId: category._id, limit }
      : "skip",
  );
  const classification = useQuery(
    api.products.getProductsByClassification,
    category && level === "l3"
      ? { classificationId: category._id, limit }
      : "skip",
  );
  const products = useQuery(
    api.products.getProductsByCategory,
    category?._id && level === "l1"
      ? {
          categoryId: category._id,
          limit,
        }
      : "skip",
  );
  const recordBehaviorEvent = useMutation(
    api.notifications.recordBehaviorEvent,
  );

  useEffect(() => {
    if (!category?._id || behaviorSubject === undefined) return;
    void recordBehaviorEvent({
      expectedClerkId: behaviorSubject,
      eventType: "category_browse",
      categoryId: category._id,
    }).catch(() => undefined);
  }, [behaviorSubject, category?._id, recordBehaviorEvent]);

  const isLoading = category === undefined;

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
            <BreadcrumbLink href={ROUTES.BROWSE}>Browse</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            {isLoading ? (
              <Skeleton className="h-4 w-24" />
            ) : (
              <BreadcrumbPage>{category?.name}</BreadcrumbPage>
            )}
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      {/* Category Header */}
      <div className="mb-6">
        {isLoading ? (
          <>
            <Skeleton className="mb-2 h-8 w-48" />
            <Skeleton className="h-4 w-64" />
          </>
        ) : (
          <>
            <h1 className="text-3xl font-bold">{category?.name}</h1>
            {category?.description && (
              <p className="mt-1 text-muted-foreground">
                {category.description}
              </p>
            )}
          </>
        )}
      </div>

      {/* Subcategories */}
      {subcategories && subcategories.length > 0 && (
        <div className="mb-6">
          <h2 className="mb-3 text-sm font-medium text-muted-foreground">
            Subcategories
          </h2>
          <div className="flex flex-wrap gap-2">
            {subcategories.map((sub) => (
              <Link key={sub._id} href={ROUTES.CATEGORY(sub.slug)}>
                <Badge
                  variant="secondary"
                  className="cursor-pointer px-3 py-1.5 text-sm hover:bg-secondary/80"
                >
                  {sub.name}
                </Badge>
              </Link>
            ))}
          </div>
        </div>
      )}

      {category === null ? (
        <p>Category not found.</p>
      ) : (
        <Suspense fallback={<Skeleton className="h-36" />}>
          <Discovery
            products={
              level === "l3"
                ? classification
                : level === "l2"
                  ? sub
                  : products?.items
            }
          />
        </Suspense>
      )}
    </div>
  );
}
