import Link from "next/link";
import { useQuery } from "convex/react";
import { formatZMW } from "@gettitonline/shared";
import { api } from "../../../../../convex/_generated/api";
import type { AccountUser } from "@/hooks/useAccountAccess";
import { ROUTES } from "@/lib/constants";
import { Skeleton } from "@/components/ui/skeleton";

export function FinanceSummary({ adminId }: { adminId: AccountUser["_id"] }) {
  const finance = useQuery(api.transactions.getPlatformFinancialSummary, { adminId });
  const stats = useQuery(api.transactions.getTransactionStats, { adminId });
  if (!finance || !stats) return <Skeleton className="h-64 w-full" />;

  const metrics = {
    "Gross received": finance.totalGrossReceived,
    "Net platform profit": finance.netPlatformProfit,
    "Held in escrow": finance.heldInEscrow,
    "Refunded to buyers": finance.refundedToBuyers,
  };
  return (
    <section className="space-y-4 rounded-xl border bg-card p-5">
      <h2 className="text-xl font-semibold">Financial summary</h2>
      {!finance.completeness.complete && <p>Financial summary needs review. Unavailable values are not zero.</p>}
      {!finance.completeness.fees && <p>Provider fees are unknown. Net platform profit is unavailable.</p>}
      {finance.review.pendingEscrows > 0 && (
        <p>Financial approval is pending. Funds remain in custody until applied.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Object.entries(metrics).map(([label, value]) => (
          <Link
            key={label}
            className="rounded-lg border p-3 hover:bg-muted"
            href={label === "Net platform profit" ? ROUTES.ADMIN_TRANSACTIONS : ROUTES.ADMIN_ESCROW}
          >
            {label}
            <strong className="block text-lg break-all">
              {value === null ? "Unavailable" : formatZMW(value)}
            </strong>
          </Link>
        ))}
      </div>
      <Link className="block font-medium hover:underline" href={ROUTES.ADMIN_TRANSACTIONS}>
        {stats.total} total transactions · {formatZMW(stats.totalVolume)} successful volume
      </Link>
      <div className="flex flex-wrap gap-2">
        {(["successful", "pending", "processing", "failed"] as const).map((status) => (
          <Link
            key={status}
            className="rounded-full bg-muted px-3 py-1 text-sm hover:underline"
            href={`${ROUTES.ADMIN_TRANSACTIONS}?status=${status}`}
          >
            {stats[status]} {status}
          </Link>
        ))}
      </div>
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        {Object.entries(stats.byPaymentMethod).map(([method, { count, volume }]) => (
          <p key={method} className="capitalize">
            {method.replaceAll("_", " ")} ({count}) · {formatZMW(volume)}
          </p>
        ))}
      </div>
    </section>
  );
}
