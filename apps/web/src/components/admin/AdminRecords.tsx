"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { formatZMW } from "@gettitonline/shared";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { api } from "../../../../../convex/_generated/api";
import { ROUTES } from "@/lib/constants";
import { useAccountAccess, type AccountUser } from "@/hooks/useAccountAccess";
import { AccountAccessNotice } from "@/components/common/AccountAccessNotice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Order = FunctionReturnType<typeof api.orders.listOrdersForAdmin>["items"][number];
type Escrow = FunctionReturnType<typeof api.escrow.listEscrowsForAdmin>["items"][number];
type Transaction = FunctionReturnType<typeof api.transactions.listTransactionsForAdmin>["items"][number];
type RecordItem = Order | Escrow | Transaction;
type Kind = "orders" | "escrow" | "transactions";
type Counts = Record<string, number>;

function label(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function matches(item: RecordItem, q: string) {
  const fields =
    "reference" in item
      ? [
          item.reference,
          item.userName,
          item.userEmail,
          item.orderNumber,
          item.description,
          item.mobileMoneyProvider,
        ]
      : [
          item.orderNumber,
          item.buyerName,
          item.buyerEmail,
          item.sellerDisplayName,
          item.sellerEmail,
          item.shippingLocation,
          "itemPreview" in item && item.itemPreview,
        ];
  return fields.some((field) => field && field.toLowerCase().includes(q));
}

function orderLink(id: string, number?: string) {
  return (
    <Link className="font-medium text-primary underline-offset-4 hover:underline" href={ROUTES.ORDER_DETAIL(id)}>
      {number ? "#" + number : "View order"}
    </Link>
  );
}

function money(value?: number) {
  return value === undefined ? "—" : formatZMW(value);
}

function parties<T extends Order | Escrow>(): ColumnDef<T>[] {
  return [
    {
      header: "Order",
      accessorKey: "orderNumber",
      cell: ({ row: { original: r } }) => (
        <>
          {orderLink("orderId" in r ? r.orderId : r._id, r.orderNumber)}
          {r.disputeId && <div>Dispute · {label(r.disputeStatus ?? "open")}</div>}
        </>
      ),
    },
    {
      header: "Created",
      accessorKey: "createdAt",
      cell: ({ row }) => new Date(row.original.createdAt).toLocaleDateString(),
    },
    { header: "Status", accessorKey: "status", cell: ({ row }) => label(row.original.status) },
    { header: "Buyer", accessorKey: "buyerName" },
    {
      header: "Seller",
      accessorKey: "sellerDisplayName",
      cell: ({ row }) => (
        <>
          {row.original.sellerDisplayName}
          {row.original.isCompanyStore && " (Company)"}
        </>
      ),
    },
    { header: "Location", accessorKey: "shippingLocation" },
  ];
}

const orders: ColumnDef<Order>[] = [
  ...parties<Order>(),
  {
    header: "Items",
    accessorKey: "itemPreview",
    cell: ({ row }) => (
      <div className="w-56 whitespace-normal break-words">
        {row.original.itemCount} {row.original.itemCount === 1 ? "item" : "items"} · {row.original.itemPreview}
      </div>
    ),
  },
  {
    header: "Escrow",
    accessorKey: "escrowStatus",
    cell: ({ row }) => label(row.original.escrowStatus ?? "None"),
  },
  { header: "Total", accessorKey: "totalAmount", cell: ({ row }) => money(row.original.totalAmount) },
];

const escrow: ColumnDef<Escrow>[] = [
  ...parties<Escrow>(),
  { header: "Gross", accessorKey: "grossAmount", cell: ({ row }) => money(row.original.grossAmount) },
  {
    header: "Seller amount",
    accessorKey: "sellerAmount",
    cell: ({ row }) => money(row.original.sellerAmount),
  },
  {
    header: "Platform fee",
    accessorKey: "platformFee",
    sortUndefined: "last",
    cell: ({ row }) => money(row.original.platformFee),
  },
  {
    header: "Refund",
    accessorKey: "refundAmount",
    sortUndefined: "last",
    cell: ({ row }) => money(row.original.refundAmount),
  },
];

const transactions: ColumnDef<Transaction>[] = [
  {
    header: "Reference",
    accessorKey: "reference",
    cell: ({ row: { original: r } }) => (
      <>
        {r.reference}
        <div>
          {r.orderId
            ? orderLink(r.orderId, r.orderNumber)
            : r.isTopUp
              ? "Wallet top-up"
              : "Standalone transaction"}
        </div>
      </>
    ),
  },
  {
    header: "Initiated",
    accessorKey: "initiatedAt",
    cell: ({ row }) => new Date(row.original.initiatedAt).toLocaleDateString(),
  },
  { header: "Status", accessorKey: "status", cell: ({ row }) => label(row.original.status) },
  {
    header: "User",
    accessorKey: "userName",
    cell: ({ row }) => (
      <>
        {row.original.userName}
        <div>{row.original.userEmail}</div>
      </>
    ),
  },
  { header: "Type", accessorKey: "type", cell: ({ row }) => label(row.original.type) },
  {
    header: "Method",
    accessorKey: "paymentMethod",
    cell: ({ row }) => (
      <>
        {label(row.original.paymentMethod)} {row.original.mobileMoneyProvider?.toUpperCase()}
      </>
    ),
  },
  { header: "Amount", accessorKey: "amount", cell: ({ row }) => money(row.original.amount) },
  {
    header: "Gateway fee",
    accessorKey: "gatewayFee",
    sortUndefined: "last",
    cell: ({ row }) => money(row.original.gatewayFee),
  },
  {
    header: "Platform fee",
    accessorKey: "platformFee",
    sortUndefined: "last",
    cell: ({ row }) => money(row.original.platformFee),
  },
  {
    header: "Seller payout",
    accessorKey: "sellerPayout",
    sortUndefined: "last",
    cell: ({ row }) => money(row.original.sellerPayout),
  },
];

export function AdminRecords({ kind }: { kind: Kind }) {
  const access = useAccountAccess();
  if (access.status !== "ready" || !access.user)
    return (
      <AccountAccessNotice
        access={access}
        heading={label(kind)}
        signInMessage="Please sign in to use this area."
      />
    );
  if (access.user.role !== "admin") return <p>Access Restricted</p>;
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <Records key={access.user._id} kind={kind} adminId={access.user._id} />
    </Suspense>
  );
}

function Records({ kind, adminId }: { kind: Kind; adminId: AccountUser["_id"] }) {
  const orderList = useQuery(api.orders.listOrdersForAdmin, kind === "orders" ? { adminId } : "skip");
  const escrowList = useQuery(api.escrow.listEscrowsForAdmin, kind === "escrow" ? { adminId } : "skip");
  const transactionList = useQuery(
    api.transactions.listTransactionsForAdmin,
    kind === "transactions" ? { adminId } : "skip",
  );
  if (orderList)
    return (
      <RecordsTable
        title="Orders"
        {...orderList}
        columns={orders}
        summary={(rows) => ({
          "Total orders": orderList.counts.all,
          Active:
            orderList.counts.paid +
            orderList.counts.processing +
            orderList.counts.shipped +
            orderList.counts.delivered,
          Disputed: orderList.counts.disputed,
          "Filtered volume": money(rows.reduce((sum, r) => sum + r.totalAmount, 0)),
        })}
      />
    );
  if (escrowList)
    return (
      <RecordsTable
        title="Escrow"
        {...escrowList}
        columns={escrow}
        summary={(rows) => ({
          "Held / disputed": escrowList.counts.held + escrowList.counts.disputed,
          "Held value": money(
            rows.reduce((sum, r) => sum + (r.status === "held" || r.status === "disputed" ? r.grossAmount : 0), 0),
          ),
          Refunds: money(rows.reduce((sum, r) => sum + (r.refundAmount ?? 0), 0)),
          "Original platform fees (before refunds)": money(rows.reduce((sum, r) => sum + r.platformFee, 0)),
        })}
      />
    );
  if (transactionList)
    return (
      <RecordsTable
        title="Transactions"
        {...transactionList}
        columns={transactions}
        summary={(rows) => ({
          "Total transactions": transactionList.counts.all,
          Successful: money(rows.reduce((sum, r) => sum + (r.status === "successful" ? r.amount : 0), 0)),
          "Transactions marked refunded": money(
            rows.reduce((sum, r) => sum + (r.status === "refunded" ? r.amount : 0), 0),
          ),
          "Recorded gateway fees": money(rows.reduce((sum, r) => sum + (r.gatewayFee ?? 0), 0)),
        })}
      />
    );
  return <Skeleton className="h-64" />;
}

function RecordsTable<T extends RecordItem>({
  title,
  items,
  counts,
  typeCounts,
  columns,
  summary,
}: {
  title: string;
  items: T[];
  counts: Counts;
  typeCounts?: Counts;
  columns: ColumnDef<T>[];
  summary: (rows: T[]) => Record<string, number | string>;
}) {
  "use no memo"; // TanStack Table v8 exposes mutable table state through stable functions.
  const params = useSearchParams();
  function selected(name: string, options?: Counts) {
    const value = params.get(name);
    return value && options && Object.hasOwn(options, value) ? value : "all";
  }
  const status = selected("status", counts);
  const type = selected("type", typeCounts);
  const urlQuery = params.get("q") ?? "";
  // Apply keystrokes immediately while Next processes replaceState. Navigation resets the draft.
  const [search, setSearch] = useState({ urlQuery, value: urlQuery });
  if (search.urlQuery !== urlQuery) setSearch({ urlQuery, value: urlQuery });
  const q = search.value.trim().toLowerCase();
  const data = useMemo(
    () =>
      items.filter(
        (r) =>
          (status === "all" || r.status === status) &&
          (type === "all" || ("type" in r && r.type === type)) &&
          (!q || matches(r, q)),
      ),
    [items, status, type, q],
  );
  // eslint-disable-next-line react-hooks/incompatible-library -- v8 stays local to this uncompiled component.
  const table = useReactTable({
    data,
    columns,
    initialState: { sorting: [{ id: typeCounts ? "initiatedAt" : "createdAt", desc: true }] },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  });
  function update(name: string, value: string) {
    const url = new URL(window.location.href);
    if (value && (name === "q" || value !== "all")) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
    window.history.replaceState(null, "", url);
  }
  function filter(name: string, options: Counts) {
    return (
      <select
        className="rounded-md border bg-background px-3 py-2 text-sm"
        aria-label={label(name)}
        value={selected(name, options)}
        onChange={(event) => update(name, event.target.value)}
      >
        {Object.entries(options).map(([key, count]) => (
          <option key={key} value={key}>
            {key === "all" ? (name === "type" ? "All types" : "All statuses") : label(key)} ({count})
          </option>
        ))}
      </select>
    );
  }
  return (
    <section className="space-y-4">
      <h1 className="text-3xl font-bold">{title}</h1>
      <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Object.entries(summary(data)).map(([key, value]) => (
          <div className="rounded-xl border bg-card p-3" key={key}>
            <dt className="text-sm text-muted-foreground">{key}</dt>
            <dd className="text-lg font-semibold break-all">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Input
          className="min-w-52 flex-1"
          type="search"
          aria-label={"Search " + title}
          placeholder={typeCounts ? "Reference, user, order or provider" : "Order, buyer, seller or city"}
          value={search.value}
          onChange={(e) => {
            setSearch({ urlQuery, value: e.target.value });
            update("q", e.target.value);
          }}
        />
        {filter("status", counts)}
        {typeCounts && filter("type", typeCounts)}
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {data.length} of {counts.all} records. Amounts reflect the filters. Counts include all records.
      </p>
      {!data.length ? (
        <p>No records match these filters.</p>
      ) : (
        <>
          <div className="rounded-lg border bg-card">
            <Table aria-label={title} className="text-card-foreground">
              <TableHeader>
                <TableRow>
                  {table.getFlatHeaders().map(({ id, column }) => {
                    const sort = column.getIsSorted();
                    return (
                      <TableHead
                        key={id}
                        aria-sort={sort === "asc" ? "ascending" : sort === "desc" ? "descending" : "none"}
                      >
                        <button onClick={column.getToggleSortingHandler()}>
                          {String(column.columnDef.header)} {sort === "asc" ? "↑" : sort === "desc" ? "↓" : "↕"}
                        </button>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.original._id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3 text-sm">
            <Button variant="outline" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
              Previous
            </Button>
            {table.getState().pagination.pageIndex + 1} / {table.getPageCount()}
            <Button variant="outline" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
              Next
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
