"use client";

import { ChangeEvent, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import { editIssues, confirmStockRemoval, type Product } from "./editListing";
import { ListingVariants } from "./ListingVariants";
import {
  emptyListing,
  buildListingPayload,
  validateListing,
  type ListingPayload,
  type ListingState,
} from "./listing";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Plus, Trash2, ImagePlus, Loader2, X, AlertCircle } from "lucide-react";
import { ROUTES, CONDITION_DISPLAY_NAMES, ZAMBIAN_PROVINCES } from "@/lib/constants";
import {
  MAX_PRODUCT_IMAGE_COUNT,
  inspectProductImage,
  validateProductImageFiles,
} from "@/lib/product-image-upload";
import { toast } from "sonner";
import { storageUploadMessage, useStorageUpload } from "@/hooks/useStorageUpload";

const SUGGESTED_SPEC_FIELDS = [
  "Brand",
  "Power",
  "Smart Capability",
  "Warranty",
  "Non-Stick",
  "Model",
  "Generation",
  "What's in the box",
  "Dishwasher Safe",
  "Appliance Type",
  "Basic Colours",
  "Barcode",
];

export function ListingForm({
  heading,
  initial = emptyListing,
  edit,
  onDelete,
  onSave,
}: {
  heading: string;
  initial?: ListingState;
  edit?: Product;
  onDelete?: () => Promise<void>;
  onSave: (payload: ListingPayload) => Promise<void>;
}) {
  const [formData, setFormData] = useState(initial.fields);
  const [images, setImages] = useState(initial.images);
  const [shippingOptions, setShippingOptions] = useState(initial.shippingOptions);
  const [specifications, setSpecifications] = useState(initial.specifications);
  const [tags, setTags] = useState(initial.tags);
  const [variants, setVariants] = useState(initial.variants);
  const state = { fields: formData, images, shippingOptions, specifications, tags, variants };
  const [tagInput, setTagInput] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [categorySearch, setCategorySearch] = useState("");
  const categories = useQuery(api.categories.getCategoriesTree);
  const parent = categories?.find((c) => c._id === formData.categoryId);
  const subcategories = parent?.subcategories;
  const child = subcategories?.find((c) => c._id === formData.subcategoryId);
  const classifications = child?.classifications;
  const matches = (item: { name: string }) =>
    item.name.toLowerCase().includes(categorySearch.trim().toLowerCase());
  const matchesSubcategory = (sub: NonNullable<typeof subcategories>[number]) =>
    matches(sub) || sub.classifications.some(matches);
  const filteredCategories =
    categories?.filter((c) => matches(c) || c.subcategories.some(matchesSubcategory)) ?? [];
  const filteredSubcategories =
    parent && matches(parent)
      ? (subcategories ?? [])
      : (subcategories?.filter(matchesSubcategory) ?? []);
  const filteredClassifications =
    (parent && matches(parent)) || (child && matches(child))
      ? (classifications ?? [])
      : (classifications?.filter(matches) ?? []);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const uploadFile = useStorageUpload();
  const uploaded = useRef(new Map<string, string>());
  const previews = useRef(new Set<string>());
  const mounted = useRef(true);
  useLayoutEffect(() => {
    const urls = previews.current;
    mounted.current = true;
    return () => {
      mounted.current = false;
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  async function handleSubmit(asDraft: boolean) {
    if (submitting.current || isUploadingImages) return;
    const issues = validateListing(state);
    if (edit) Object.assign(issues, editIssues(initial, state));
    if (!classifications?.some((c) => c._id === formData.classificationId))
      issues.categoryId = "Select an active category, subcategory and classification.";
    setErrors(issues);
    if (Object.keys(issues).length) {
      toast.error(Object.values(issues)[0]);
      return;
    }
    if (edit && !confirmStockRemoval(initial, state)) return;
    submitting.current = true;
    setIsSubmitting(true);
    try {
      for (const image of images) {
        if (!image.file || uploaded.current.has(image.url)) continue;
        const outcome = await uploadFile(image.file);
        if (!mounted.current) return;
        if (outcome.status !== "uploaded") throw new Error(storageUploadMessage(outcome));
        uploaded.current.set(image.url, outcome.url);
      }
      await onSave(
        buildListingPayload(state, asDraft ? "draft" : "pending_review", uploaded.current),
      );
    } catch (error) {
      if (!mounted.current) return;
      submitting.current = false;
      setIsSubmitting(false);
      toast.error(error instanceof Error ? error.message : "Failed to save listing");
    }
  }

  async function handleDelete() {
    if (
      !edit ||
      !onDelete ||
      submitting.current ||
      !window.confirm(`Permanently delete “${edit.title}”? This cannot be undone.`)
    )
      return;
    submitting.current = true;
    setIsSubmitting(true);
    try {
      await onDelete();
    } catch {
      if (!mounted.current) return;
      submitting.current = false;
      setIsSubmitting(false);
      toast.error("Could not delete this listing. Try again.");
    }
  }

  const addShippingOption = () => {
    setShippingOptions([...shippingOptions, { name: "", price: 0, estimatedDays: "" }]);
  };

  const removeShippingOption = (index: number) => {
    if (shippingOptions.length > 1) {
      setShippingOptions(shippingOptions.filter((_, i) => i !== index));
    }
  };

  const updateShippingOption = (
    index: number,
    field: keyof ListingPayload["shippingOptions"][number],
    value: string | number,
  ) => {
    const updated = [...shippingOptions];
    updated[index] = { ...updated[index], [field]: value };
    setShippingOptions(updated);
  };

  const addSpecification = () => {
    setSpecifications([...specifications, { key: "", value: "" }]);
  };

  const addSuggestedSpecification = (key: string) => {
    setSpecifications((current) => {
      const hasField = current.some((spec) => spec.key.trim().toLowerCase() === key.toLowerCase());
      if (hasField) return current;

      const firstEmptyIndex = current.findIndex((spec) => !spec.key.trim() && !spec.value.trim());
      if (firstEmptyIndex >= 0) {
        return current.map((spec, index) =>
          index === firstEmptyIndex ? { key, value: "" } : spec,
        );
      }

      return [...current, { key, value: "" }];
    });
  };

  const removeSpecification = (index: number) => {
    setSpecifications(specifications.filter((_, i) => i !== index));
  };

  const updateSpecification = (index: number, field: "key" | "value", value: string) => {
    const updated = [...specifications];
    updated[index] = { ...updated[index], [field]: value };
    setSpecifications(updated);
  };

  const addTag = () => {
    const tag = tagInput.trim().toLowerCase();
    if (tag && !tags.includes(tag) && tags.length < 10) {
      setTags([...tags, tag]);
      setTagInput("");
    }
  };

  const removeTag = (tag: string) => {
    setTags(tags.filter((t) => t !== tag));
  };

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!files.length || isUploadingImages || submitting.current) return;
    const result = validateProductImageFiles(files, images.length);
    setIsUploadingImages(true);
    try {
      const inspected = await Promise.all(
        result.acceptedFiles.map(async (file) => ({
          file,
          dimensions: await inspectProductImage(file),
        })),
      );
      if (!mounted.current) return;
      const additions = inspected.flatMap(({ file, dimensions }) => {
        if (typeof dimensions === "string") {
          result.errors.push(dimensions);
          return [];
        }
        const url = URL.createObjectURL(file);
        previews.current.add(url);
        return [{ file, url, ...dimensions, sizeBytes: file.size, mimeType: file.type }];
      });
      setImages((current) => [...current, ...additions]);
      if (result.errors.length) toast.error(result.errors[0]);
      setErrors((current) => {
        const next = { ...current };
        if (result.errors.length) next.images = result.errors[0];
        else delete next.images;
        return next;
      });
    } finally {
      if (mounted.current) setIsUploadingImages(false);
    }
  }

  function removeImage(index: number) {
    const { url } = images[index];
    if (previews.current.delete(url)) URL.revokeObjectURL(url);
    uploaded.current.delete(url);
    setImages(images.filter((_, i) => i !== index));
    if (index === 0) setFormData({ ...formData, primaryWhiteBackground: false });
    const prune = (media: Record<string, string[]>) =>
      Object.fromEntries(
        Object.entries(media).map(([key, urls]) => [key, urls.filter((item) => item !== url)]),
      );
    setVariants({
      ...variants,
      colorMedia: prune(variants.colorMedia),
      combinationMedia: prune(variants.combinationMedia),
      existingCombinations: variants.existingCombinations.map((row) => ({
        ...row,
        primaryImage: row.primaryImage === url ? undefined : row.primaryImage,
        galleryImages: row.galleryImages?.filter((item) => item !== url),
      })),
    });
  }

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
            <BreadcrumbLink href={ROUTES.SELL}>Catalog</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{heading}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <h1 className="mb-6 text-2xl font-bold">{heading}</h1>

      {edit && ["changes_requested", "rejected"].includes(edit.status) && (
        <div className="mb-6 rounded-lg border p-4">
          <strong>{edit.status === "rejected" ? "Listing rejected" : "Changes requested"}</strong>
          <p className="whitespace-pre-wrap break-words">
            {edit.reviewNotes || "No reviewer notes provided."}
          </p>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Main Form */}
        <div inert={isSubmitting} className="lg:col-span-2 min-w-0 space-y-6">
          {/* Basic Info */}
          <Card>
            <CardHeader>
              <CardTitle>Basic Information</CardTitle>
              <CardDescription>Add the essential details about your product</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="title">Title *</Label>
                <Input
                  id="title"
                  placeholder="e.g., Honda Civic Front Brake Pads"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className={errors.title ? "border-destructive" : ""}
                />
                {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="brand">Brand *</Label>
                  <Input
                    id="brand"
                    placeholder="e.g., Samsung, Nike, Getitonline"
                    value={formData.brand}
                    onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                    className={errors.brand ? "border-destructive" : ""}
                  />
                  {errors.brand && <p className="text-sm text-destructive">{errors.brand}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="sku">SKU *</Label>
                  <Input
                    id="sku"
                    placeholder="Unique seller SKU"
                    value={formData.sku}
                    onChange={(e) => setFormData({ ...formData, sku: e.target.value })}
                    className={errors.sku ? "border-destructive" : ""}
                  />
                  {errors.sku && <p className="text-sm text-destructive">{errors.sku}</p>}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="shortDescription">Short Description *</Label>
                <Input
                  id="shortDescription"
                  placeholder="One-line buyer-facing summary"
                  value={formData.shortDescription}
                  onChange={(e) => setFormData({ ...formData, shortDescription: e.target.value })}
                  className={errors.shortDescription ? "border-destructive" : ""}
                />
                {errors.shortDescription && (
                  <p className="text-sm text-destructive">{errors.shortDescription}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="keyFeatures">Key Features *</Label>
                <Textarea
                  id="keyFeatures"
                  placeholder="Add 3–5 features, one per line"
                  value={formData.keyFeatures}
                  onChange={(e) => setFormData({ ...formData, keyFeatures: e.target.value })}
                  rows={4}
                  className={errors.keyFeatures ? "border-destructive" : ""}
                />
                {errors.keyFeatures && (
                  <p className="text-sm text-destructive">{errors.keyFeatures}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="description">Description *</Label>
                <Textarea
                  id="description"
                  placeholder="Describe your product in detail. Include condition, features, and any relevant information buyers should know."
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  rows={6}
                  className={errors.description ? "border-destructive" : ""}
                />
                {errors.description && (
                  <p className="text-sm text-destructive">{errors.description}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  {formData.description.length} characters
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  {!categories ? (
                    <p>Loading categories…</p>
                  ) : !categories.length ? (
                    <p>No active categories available.</p>
                  ) : !filteredCategories.length ? (
                    <p>No matching categories.</p>
                  ) : subcategories && !subcategories.length ? (
                    <p>No active subcategories.</p>
                  ) : classifications && !classifications.length ? (
                    <p>No active classifications. Ask an admin to complete this category.</p>
                  ) : null}
                  <Label htmlFor="categorySearch">Search Categories</Label>
                  <Input
                    id="categorySearch"
                    placeholder="Filter category, subcategory, or classification"
                    value={categorySearch}
                    onChange={(e) => setCategorySearch(e.target.value)}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="category">Category *</Label>
                  <Select
                    value={formData.categoryId}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        categoryId: value,
                        subcategoryId: "",
                        classificationId: "",
                      })
                    }
                  >
                    <SelectTrigger
                      id="category"
                      className={errors.categoryId ? "border-destructive" : ""}
                    >
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredCategories.map((cat) => (
                        <SelectItem key={cat._id} value={cat._id}>
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.categoryId && (
                    <p className="text-sm text-destructive">{errors.categoryId}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="subcategory">Subcategory *</Label>
                  <Select
                    value={formData.subcategoryId}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        subcategoryId: value,
                        classificationId: "",
                      })
                    }
                    disabled={!formData.categoryId || !subcategories?.length}
                  >
                    <SelectTrigger
                      id="subcategory"
                      className={errors.subcategoryId ? "border-destructive" : ""}
                    >
                      <SelectValue placeholder="Select subcategory" />
                    </SelectTrigger>
                    <SelectContent>
                      {filteredSubcategories.map((sub) => (
                        <SelectItem key={sub._id} value={sub._id}>
                          {sub.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.subcategoryId && (
                    <p className="text-sm text-destructive">{errors.subcategoryId}</p>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="classification">Classification *</Label>
                <Select
                  value={formData.classificationId}
                  onValueChange={(value) => setFormData({ ...formData, classificationId: value })}
                  disabled={!formData.subcategoryId || !classifications?.length}
                >
                  <SelectTrigger
                    id="classification"
                    className={errors.classificationId ? "border-destructive" : ""}
                  >
                    <SelectValue placeholder="Select classification" />
                  </SelectTrigger>
                  <SelectContent>
                    {filteredClassifications.map((classification) => (
                      <SelectItem key={classification._id} value={classification._id}>
                        {classification.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.classificationId && (
                  <p className="text-sm text-destructive">{errors.classificationId}</p>
                )}
              </div>

              <div className="space-y-2">
                <Label>Condition *</Label>
                <RadioGroup
                  value={formData.condition}
                  onValueChange={(value) =>
                    setFormData({
                      ...formData,
                      condition: value as typeof formData.condition,
                    })
                  }
                  className="flex flex-wrap gap-4"
                >
                  {Object.entries(CONDITION_DISPLAY_NAMES).map(([value, label]) => (
                    <div key={value} className="flex items-center space-x-2">
                      <RadioGroupItem value={value} id={`condition-${value}`} />
                      <Label htmlFor={`condition-${value}`}>{label}</Label>
                    </div>
                  ))}
                </RadioGroup>
              </div>
            </CardContent>
          </Card>

          {/* Images */}
          <Card>
            <CardHeader>
              <CardTitle>Images</CardTitle>
              <CardDescription>
                Add 3-8 JPG or PNG photos. Each image must be at least 1000x1000 and up to 5 MB.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {images.map((image, index) => (
                  <div key={index} className="relative group">
                    <div className="aspect-square overflow-hidden rounded-lg bg-muted">
                      <img
                        src={image.url}
                        alt={`Product ${index + 1}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <Button
                      variant="destructive"
                      type="button"
                      size="icon"
                      className="absolute top-2 right-2 h-6 w-6"
                      aria-label={`Remove photo ${index + 1}`}
                      onClick={() => removeImage(index)}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                    {index === 0 && (
                      <span className="absolute bottom-2 left-2 text-xs bg-black/70 text-white px-2 py-0.5 rounded">
                        Main
                      </span>
                    )}
                  </div>
                ))}

                {images.length < MAX_PRODUCT_IMAGE_COUNT && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png"
                      multiple
                      className="hidden"
                      onChange={handleImageUpload}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploadingImages}
                      className="aspect-square rounded-lg border-2 border-dashed border-muted-foreground/25 hover:border-muted-foreground/50 flex flex-col items-center justify-center gap-2 transition-colors disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isUploadingImages ? (
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                      ) : (
                        <ImagePlus className="h-8 w-8 text-muted-foreground" />
                      )}
                      <span className="text-xs text-muted-foreground">
                        {isUploadingImages ? "Checking..." : "Add Photo"}
                      </span>
                    </button>
                  </>
                )}
              </div>
              <Label className="mt-4">
                <input
                  type="checkbox"
                  disabled={!images.length}
                  checked={formData.primaryWhiteBackground}
                  onChange={(e) =>
                    setFormData({ ...formData, primaryWhiteBackground: e.target.checked })
                  }
                />
                I confirm the primary image uses a white background.
              </Label>
              {errors.images && <p className="mt-2 text-sm text-destructive">{errors.images}</p>}
            </CardContent>
          </Card>

          {/* Pricing */}
          <Card>
            <CardHeader>
              <CardTitle>Pricing & Inventory</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="price">Price (ZMW) *</Label>
                  <Input
                    id="price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    className={errors.price ? "border-destructive" : ""}
                  />
                  {errors.price && <p className="text-sm text-destructive">{errors.price}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="compareAtPrice">Compare at Price</Label>
                  <Input
                    id="compareAtPrice"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Original price"
                    value={formData.compareAtPrice}
                    onChange={(e) => setFormData({ ...formData, compareAtPrice: e.target.value })}
                  />
                  <p className="text-xs text-muted-foreground">Optional, for showing discounts</p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="quantity">
                    {variants.attributes.length ? "Default stock for new variants" : "Quantity *"}
                  </Label>
                  <Input
                    id="quantity"
                    type="number"
                    min="0"
                    value={formData.quantity}
                    onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                    className={errors.quantity ? "border-destructive" : ""}
                  />
                  {errors.quantity && <p className="text-sm text-destructive">{errors.quantity}</p>}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="lowStockThreshold">Low-stock Threshold</Label>
                  <Input
                    id="lowStockThreshold"
                    type="number"
                    min="0"
                    placeholder="e.g., 5"
                    value={formData.lowStockThreshold}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        lowStockThreshold: e.target.value,
                      })
                    }
                    className={errors.lowStockThreshold ? "border-destructive" : ""}
                  />
                  {errors.lowStockThreshold && (
                    <p className="text-sm text-destructive">{errors.lowStockThreshold}</p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="availabilityStatus">Availability</Label>
                  <Select
                    value={formData.availabilityStatus}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        availabilityStatus: value as typeof formData.availabilityStatus,
                      })
                    }
                  >
                    <SelectTrigger id="availabilityStatus">
                      <SelectValue placeholder="Select availability" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="in_stock">In stock</SelectItem>
                      <SelectItem value="low_stock">Low stock</SelectItem>
                      <SelectItem value="out_of_stock">Out of stock</SelectItem>
                      <SelectItem value="preorder">Preorder</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="weightKg">Weight (kg)</Label>
                  <Input
                    id="weightKg"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="e.g., 1.25"
                    value={formData.weightKg}
                    onChange={(e) => setFormData({ ...formData, weightKg: e.target.value })}
                  />
                </div>
              </div>

              {formData.availabilityStatus === "preorder" && (
                <div className="space-y-2">
                  <Label htmlFor="preorderExpectedShipDate">Expected Ship Date (optional)</Label>
                  <Input
                    id="preorderExpectedShipDate"
                    type="date"
                    value={formData.preorderExpectedShipDate}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        preorderExpectedShipDate: e.target.value,
                      })
                    }
                    className={errors.preorderExpectedShipDate ? "border-destructive" : ""}
                  />
                  {errors.preorderExpectedShipDate && (
                    <p className="text-sm text-destructive">{errors.preorderExpectedShipDate}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Shipping */}
          <Card>
            <CardHeader>
              <CardTitle>Shipping Options</CardTitle>
              <CardDescription>Define shipping methods and their costs</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {shippingOptions.map((option, index) => (
                <div key={index} className="flex gap-3 items-start">
                  <div className="flex-1 grid gap-3 sm:grid-cols-3">
                    <Input
                      placeholder="Shipping method"
                      value={option.name}
                      onChange={(e) => updateShippingOption(index, "name", e.target.value)}
                    />
                    <Input
                      type="number"
                      min="0"
                      placeholder="Price (ZMW)"
                      value={Number.isFinite(option.price) ? option.price : ""}
                      onChange={(e) => updateShippingOption(index, "price", e.target.valueAsNumber)}
                    />
                    <Input
                      placeholder="Est. delivery (e.g., 3-5 days)"
                      value={option.estimatedDays}
                      onChange={(e) => updateShippingOption(index, "estimatedDays", e.target.value)}
                    />
                  </div>
                  {shippingOptions.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove shipping option"
                      onClick={() => removeShippingOption(index)}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>
              ))}
              {errors.shipping && <p className="text-sm text-destructive">{errors.shipping}</p>}
              <Button variant="outline" size="sm" onClick={addShippingOption}>
                <Plus className="mr-2 h-4 w-4" />
                Add Shipping Option
              </Button>
            </CardContent>
          </Card>

          {/* Location */}
          <Card>
            <CardHeader>
              <CardTitle>Location</CardTitle>
              <CardDescription>Where is the item located? (Optional)</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="city">City</Label>
                  <Input
                    id="city"
                    placeholder="e.g., Lusaka"
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="province">Province</Label>
                  <Select
                    value={formData.province}
                    onValueChange={(value) => setFormData({ ...formData, province: value })}
                  >
                    <SelectTrigger id="province">
                      <SelectValue placeholder="Select province" />
                    </SelectTrigger>
                    <SelectContent>
                      {ZAMBIAN_PROVINCES.map((province) => (
                        <SelectItem key={province} value={province}>
                          {province}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Product and package</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                The package uses the same dimensions and weight as the product.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                {(["lengthCm", "widthCm", "heightCm"] as const).map((field, index) => (
                  <label key={field}>
                    {["Length", "Width", "Height"][index]} (cm)
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={formData[field]}
                      onChange={(e) => setFormData({ ...formData, [field]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <label className="block">
                Material
                <Input
                  value={formData.material}
                  onChange={(e) => setFormData({ ...formData, material: e.target.value })}
                />
              </label>
              <label className="block">
                Colour (used when there are no Color variants)
                <Input
                  value={formData.color}
                  onChange={(e) => setFormData({ ...formData, color: e.target.value })}
                />
              </label>
              <label className="block">
                Optional add-ons, one per line (name | price in ZMW | optional description)
                <Textarea
                  value={formData.addOnsText}
                  placeholder="Gift wrap | 10 | Recycled paper"
                  onChange={(e) => setFormData({ ...formData, addOnsText: e.target.value })}
                />
              </label>
            </CardContent>
          </Card>

          {/* Product Standards */}
          <Card>
            <CardHeader>
              <CardTitle>Product Standards</CardTitle>
              <CardDescription>
                Add warranty, origin, and model details for buyer confidence
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="countryOfOrigin">Country of Origin</Label>
                  <Input
                    id="countryOfOrigin"
                    placeholder="e.g., Zambia"
                    value={formData.countryOfOrigin}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        countryOfOrigin: e.target.value,
                      })
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="modelNumber">Model Number</Label>
                  <Input
                    id="modelNumber"
                    placeholder="Manufacturer model"
                    value={formData.modelNumber}
                    onChange={(e) => setFormData({ ...formData, modelNumber: e.target.value })}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="warrantyType">Warranty</Label>
                  <Select
                    value={formData.warrantyType}
                    onValueChange={(value) =>
                      setFormData({
                        ...formData,
                        warrantyType: value as typeof formData.warrantyType,
                      })
                    }
                  >
                    <SelectTrigger id="warrantyType">
                      <SelectValue placeholder="Select warranty" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No warranty</SelectItem>
                      <SelectItem value="seller">Seller warranty</SelectItem>
                      <SelectItem value="manufacturer">Manufacturer warranty</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {formData.warrantyType !== "none" && (
                <div className="space-y-2">
                  <label className="block">
                    Warranty provider
                    <Input
                      value={formData.warrantyProvider}
                      onChange={(e) =>
                        setFormData({ ...formData, warrantyProvider: e.target.value })
                      }
                    />
                  </label>
                  <label className="block">
                    Warranty terms
                    <Textarea
                      value={formData.warrantyTerms}
                      onChange={(e) => setFormData({ ...formData, warrantyTerms: e.target.value })}
                    />
                  </label>
                  <Label htmlFor="warrantyDurationDays">Warranty Duration (days)</Label>
                  <Input
                    id="warrantyDurationDays"
                    type="number"
                    min="1"
                    placeholder="e.g., 365"
                    value={formData.warrantyDurationDays}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        warrantyDurationDays: e.target.value,
                      })
                    }
                  />
                </div>
              )}
            </CardContent>
          </Card>

          {initial.legacy?.length && !initial.variants.attributes.length ? (
            <Card>
              <CardHeader>
                <CardTitle>Legacy variants</CardTitle>
                <CardDescription>
                  These options are preserved as stored and cannot be edited here.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {initial.legacy.map(({ name, options }) => (
                  <div key={name}>
                    <strong>{name}</strong>
                    {options.map((o) => (
                      <p key={o.value} className="break-words">
                        {o.value} · {o.sku ?? "No SKU"} · {o.quantity ?? "—"} in stock · Price
                        adjustment {o.priceDelta ?? 0}
                      </p>
                    ))}
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : (
            <ListingVariants state={state} onChange={setVariants} />
          )}

          {/* Specifications */}
          <Card>
            <CardHeader>
              <CardTitle>Specifications</CardTitle>
              <CardDescription>Add technical details about your product</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_SPEC_FIELDS.map((field) => (
                  <Button
                    key={field}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={specifications.some(
                      (spec) => spec.key.trim().toLowerCase() === field.toLowerCase(),
                    )}
                    onClick={() => addSuggestedSpecification(field)}
                  >
                    {field}
                  </Button>
                ))}
              </div>
              {specifications.map((spec, index) => (
                <div key={index} className="flex gap-3 items-center">
                  <Input
                    placeholder="Specification name"
                    value={spec.key}
                    onChange={(e) => updateSpecification(index, "key", e.target.value)}
                  />
                  <Input
                    placeholder="Value"
                    value={spec.value}
                    onChange={(e) => updateSpecification(index, "value", e.target.value)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Remove specification"
                    onClick={() => removeSpecification(index)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              ))}
              <Button variant="outline" size="sm" onClick={addSpecification}>
                <Plus className="mr-2 h-4 w-4" />
                Add Specification
              </Button>
              {errors.specifications && (
                <p className="text-sm text-destructive">{errors.specifications}</p>
              )}
            </CardContent>
          </Card>

          {/* Tags */}
          <Card>
            <CardHeader>
              <CardTitle>Tags</CardTitle>
              <CardDescription>
                Add keywords to help buyers find your product (Optional)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2 mb-4">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-secondary text-sm"
                  >
                    {tag}
                    <button aria-label={`Remove tag ${tag}`} onClick={() => removeTag(tag)}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2">
                <Input
                  placeholder="Add a tag"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyPress={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                />
                <Button variant="outline" onClick={addTag} disabled={tags.length >= 10}>
                  Add
                </Button>
              </div>
              <p className="text-xs text-muted-foreground mt-2">{tags.length}/10 tags</p>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="lg:col-span-1">
          <Card className="sticky top-4">
            <CardHeader>
              <CardTitle>{edit ? "Save changes" : "Publish Listing"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-lg bg-muted p-4">
                <p className="text-sm text-muted-foreground">
                  {edit?.status === "active"
                    ? "Saving this live listing hides it from buyers. Submit it for review to make it visible again after approval. Saving as a draft keeps it hidden."
                    : "Your listing will be reviewed before going live. Make sure all information is accurate."}
                </p>
              </div>

              {Object.keys(errors).length > 0 && (
                <div className="rounded-lg bg-destructive/10 p-4 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-destructive mt-0.5" />
                  <p role="alert" className="text-sm text-destructive">
                    {Object.values(errors).join(" ")}
                  </p>
                </div>
              )}

              <Separator />

              <Button
                className="w-full"
                size="lg"
                onClick={() => handleSubmit(false)}
                disabled={isSubmitting || isUploadingImages || !categories}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : edit ? (
                  "Submit for review"
                ) : (
                  "Publish Listing"
                )}
              </Button>

              <Button
                variant="outline"
                className="w-full"
                onClick={() => handleSubmit(true)}
                disabled={isSubmitting || isUploadingImages || !categories}
              >
                Save as Draft
              </Button>

              {edit && onDelete && (
                <Button
                  variant="destructive"
                  className="w-full"
                  disabled={isSubmitting || isUploadingImages}
                  onClick={handleDelete}
                >
                  Delete listing
                </Button>
              )}
              <Button variant="ghost" className="w-full" asChild>
                <Link href={ROUTES.SELL}>Cancel</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
