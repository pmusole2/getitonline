"use client";

import { Button } from "@/components/ui/button";

export default function SellerOrdersError({ reset }: { reset: () => void }) {
  return (
    <div className="container py-16 text-center">
      <h1 className="mb-4 text-2xl font-bold">Seller orders are unavailable</h1>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
