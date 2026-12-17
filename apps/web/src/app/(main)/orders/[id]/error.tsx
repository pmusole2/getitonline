"use client";

import { Button } from "@/components/ui/button";

export default function OrderError({ reset }: { reset: () => void }) {
  return (
    <div className="container space-y-4 py-8">
      <h1 className="text-xl font-semibold">Order details unavailable</h1>
      <p role="alert">Reload the order to check its status before repeating an action.</p>
      <Button onClick={reset}>Reload order</Button>
    </div>
  );
}
