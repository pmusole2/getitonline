"use client";

import { Button } from "@/components/ui/button";

export default function AdminError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p>Unable to load this page.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
