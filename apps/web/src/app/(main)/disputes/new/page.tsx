"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { DisputeAccess, type Case } from "@/components/disputes/shared";
import { CreateDispute } from "@/components/disputes/CreateDispute";

function NewCase() {
  const id = useSearchParams().get("orderId") as Case["orderId"] | null;
  return (
    <DisputeAccess>
      {(user) =>
        id ? (
          <CreateDispute
            key={JSON.stringify([user._id, user.clerkId, user.role, id])}
            orderId={id}
            buyerId={user._id}
          />
        ) : (
          <p>Select an order to open a dispute.</p>
        )
      }
    </DisputeAccess>
  );
}
export default function NewDispute() {
  return (
    <Suspense fallback={<p>Loading order…</p>}>
      <NewCase />
    </Suspense>
  );
}
