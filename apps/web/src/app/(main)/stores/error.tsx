"use client";

import { Button } from "@/components/ui/button";

export default function StoresError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="container space-y-4 py-12 text-center">
      <p>Unable to load stores.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
