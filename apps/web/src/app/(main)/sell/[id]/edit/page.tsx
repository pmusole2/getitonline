"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useConvex, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../../../convex/_generated/dataModel";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { ListingForm } from "@/components/listings/ListingForm";
import {
  canEditListing,
  listingUpdate,
  loadListing,
  type Product,
} from "@/components/listings/editListing";
import type { ListingPayload } from "@/components/listings/listing";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";

export default function EditListingPage() {
  const access = useAccountAccess();
  const productId = useParams().id as Id<"products">;
  const user = access.status === "ready" ? access.user : null;
  const product = useQuery(api.products.getProduct, user ? { productId } : "skip");
  if (!user)
    return (
      <AccountAccessNotice
        access={access}
        heading="Edit listing"
        signInMessage="Sign in to edit your listing."
      />
    );
  return (
    <Editor
      key={`${user.clerkId}:${user._id}:${user.role}:${productId}`}
      product={
        product && product._id === productId && canEditListing(user, product)
          ? product
          : product === undefined
            ? undefined
            : null
      }
    />
  );
}

function Editor({ product }: { product: Product | null | undefined }) {
  const router = useRouter();
  const client = useConvex();
  const update = useMutation(api.products.updateProduct);
  const submit = useMutation(api.products.submitForReview);
  const remove = useMutation(api.products.deleteProduct);
  const [writing, setWriting] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [revision, setRevision] = useState(0);
  const current = useRef(product);
  useLayoutEffect(() => {
    current.current = product;
    return () => {
      current.current = undefined;
    };
  }, [product]);

  // Keep this session mounted through the mutation's own subscription update,
  // including the null result when the listing disappears after deletion.
  if (writing && !product)
    return (
      <p role="status" className="container py-12">
        Updating listing…
      </p>
    );
  if (product === undefined) return <Skeleton className="container my-6 h-96" />;
  if (!product)
    return (
      <div className="container py-12">
        <h1 className="mb-4 text-xl font-bold">
          Listing unavailable or you don’t have access to edit it.
        </h1>
        <Link className="underline" href={ROUTES.SELL}>
          Back to Sell
        </Link>
      </div>
    );

  async function write(original: Product, payload?: ListingPayload) {
    const productId = original._id;
    const latest = await client.query(api.products.getProduct, { productId });
    if (!current.current) return;
    if (
      current.current.updatedAt !== original.updatedAt ||
      latest?.updatedAt !== original.updatedAt
    ) {
      setConflict(true);
      return;
    }
    const changes = payload && listingUpdate(original, loadListing(original), payload);
    const statusOnly = changes && Object.keys(changes).length === 2;
    if (statusOnly && changes.status === original.status) {
      toast.success("Listing is already up to date");
      router.replace(ROUTES.SELL);
      return;
    }
    setWriting(true);
    try {
      if (!changes) await remove({ productId });
      else if (
        changes.status === "pending_review" &&
        ["draft", "changes_requested"].includes(original.status) &&
        statusOnly
      )
        await submit({ productId });
      else await update(changes);
    } catch {
      setWriting(false);
      throw new Error("Could not update this listing. Check your access and try again.");
    }
    if (current.current === undefined) return;
    toast.success(
      !changes
        ? "Listing deleted"
        : changes.status === "draft"
          ? "Draft saved"
          : "Listing submitted for review",
    );
    router.replace(ROUTES.SELL);
  }

  return (
    <ListingSnapshot
      key={revision}
      product={product}
      write={write}
      conflict={conflict}
      writing={writing}
      reload={() => {
        setConflict(false);
        setRevision(revision + 1);
      }}
    />
  );
}

function ListingSnapshot({
  product,
  write,
  conflict,
  writing,
  reload,
}: {
  product: Product;
  write: (original: Product, payload?: ListingPayload) => Promise<void>;
  conflict: boolean;
  writing: boolean;
  reload: () => void;
}) {
  const [original] = useState(product);
  const [initial] = useState(() => loadListing(original));
  if (conflict || (!writing && product.updatedAt !== original.updatedAt))
    return (
      <div className="container space-y-4 py-12">
        <p role="alert">
          This listing changed while you were editing it. Reload the latest version before saving.
        </p>
        <Button onClick={reload}>Reload latest version</Button>
      </div>
    );
  return (
    <ListingForm
      heading="Edit listing"
      initial={initial}
      edit={original}
      onSave={(payload) => write(original, payload)}
      onDelete={() => write(original)}
    />
  );
}
