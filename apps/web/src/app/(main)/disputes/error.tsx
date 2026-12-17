"use client";
import { Button } from "@/components/ui/button";
export default function DisputeError({ reset }: { reset: () => void }) {
  return (
    <div className="container space-y-4 py-8">
      <p role="alert">
        Unable to load disputes. Check the link and make sure you’re signed in to the right account.
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
