"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants";

export default function MessageError({ reset }: { reset: () => void }) {
  return (
    <div className="container space-y-4 py-12 text-center">
      <p role="alert">
        These messages are unavailable. Check your account or try again.
      </p>
      <Button variant="outline" asChild>
        <Link href={ROUTES.MESSAGES}>All messages</Link>
      </Button>{" "}
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
