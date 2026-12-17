"use client";

import { Button } from "@/components/ui/button";

export default function CategoriesError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="space-y-4">
      <p>Could not load categories.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
