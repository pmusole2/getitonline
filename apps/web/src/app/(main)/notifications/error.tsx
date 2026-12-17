"use client";

import { Button } from "@/components/ui/button";

export default function NotificationsError({ reset }: { reset: () => void }) {
  return (
    <div className="container space-y-4 py-12 text-center">
      <p role="alert">Couldn’t load notifications.</p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
