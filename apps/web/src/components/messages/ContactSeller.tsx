"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useConvex, useMutation } from "convex/react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { useAccountAccess } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";

export function ContactSeller({ productId }: { productId: Id<"products"> }) {
  const { status, user } = useAccountAccess();
  const router = useRouter();
  const client = useConvex();
  const start = useMutation(api.conversations.startConversation);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = status === "ready";
    return () => {
      active.current = false;
    };
  }, [status]);

  if (status === "signed-out")
    return (
      <Button className="mt-4 w-full" variant="outline" asChild>
        <Link
          href={`${ROUTES.SIGN_IN}?redirect_url=${encodeURIComponent(ROUTES.PRODUCT(productId))}`}
        >
          Contact seller
        </Link>
      </Button>
    );
  if (status !== "ready" || !user) return null;

  async function contact(buyerId: Id<"users">) {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const existing = await client.query(
        api.conversations.getExistingConversation,
        { buyerId, viewerId: buyerId, productId },
      );
      if (!active.current) return;
      const id = existing?._id ?? (await start({ productId, buyerId }));
      if (active.current) router.push(ROUTES.CONVERSATION(id));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <Button
        variant="outline"
        className="mt-4 w-full"
        onClick={() => contact(user._id)}
        disabled={pending}
      >
        Contact seller
      </Button>
      {failed && (
        <p role="alert">Could not open this conversation. Please try again.</p>
      )}
    </>
  );
}
