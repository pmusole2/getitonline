import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import React, { createElement, type ComponentType } from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as table from "@tanstack/react-table";
import { getFunctionName } from "convex/server";
import { api } from "../../../../../convex/_generated/api";
import { listOrdersForAdmin } from "../../../../../convex/orders";
import { listTransactionsForAdmin } from "../../../../../convex/transactions";
import { listEscrowsForAdmin } from "../../../../../convex/escrow";
import { createCtx, createDb } from "../../../../../tests/support/convexFakeDb";
import { invokeFakeFunction } from "../../../../../tests/support/convexFakeActionCtx";
import { createControls, createHarness } from "../../../../../tests/support/componentHarness";
import { createFakeConvexClient, mountUnderConvex } from "../../../../../tests/support/realReactRender";
import { formatZMW } from "../../../../../packages/shared/src/utils/currency";

const src = fileURLToPath(new URL("../../", import.meta.url));
function setup(kind: string, queries: Record<string, unknown>, search = "", role = "admin") {
  const params = new URLSearchParams(search);
  const calls: string[] = [];
  const harness = createHarness({
    controls: createControls(),
    aliases: { "@/": src },
    convexApi: { api },
    files: {
      [src + "hooks/useAccountAccess.ts"]: {
        useAccountAccess: () => ({ status: "ready", user: { role, _id: "users|test" } }),
      },
      [src + "components/ui/button.tsx"]: { Button: "button" },
      [src + "components/ui/input.tsx"]: { Input: "input" },
      [src + "lib/utils.ts"]: { cn: () => "" },
    },
    packages: {
      react: React,
      "react/jsx-runtime": jsx,
      "@tanstack/react-table": table,
      "@gettitonline/shared": { formatZMW },
      "next/link": { __esModule: true, default: "a" },
      "next/navigation": { useSearchParams: () => params },
      "convex/react": {
        useQuery: (fn: Parameters<typeof getFunctionName>[0], args: unknown) => {
          if (args === "skip") return;
          const name = getFunctionName(fn);
          calls.push(name);
          return queries[name];
        },
      },
    },
  });
  const path =
    kind === "summary" ? "components/admin/FinanceSummary.tsx" : "app/(admin)/admin/" + kind + "/page.tsx";
  const Page = harness.load(src + path)[kind === "summary" ? "FinanceSummary" : "default"] as ComponentType;
  return { Page, calls, params };
}

function render(kind: string, queries: Record<string, unknown>, search = "", role = "admin") {
  const { Page, calls } = setup(kind, queries, search, role);
  return { html: renderToStaticMarkup(createElement(Page)), calls };
}

test("moderator sees restricted pages without a query and cannot use an admin ID in Convex", async () => {
  const db = createDb({ users: [{ _id: "users|mod", clerkId: "mod", role: "moderator", isBanned: false }] });
  for (const [kind, fn] of Object.entries({
    orders: listOrdersForAdmin,
    transactions: listTransactionsForAdmin,
    escrow: listEscrowsForAdmin,
  })) {
    const { html, calls } = render(kind, {}, "", "moderator");
    assert.match(html, /Access Restricted/);
    assert.deepEqual(calls, []);
    await assert.rejects(invokeFakeFunction(fn, createCtx(db, "mod"), { adminId: "users|admin" }), /Unauthorized/);
  }
});

test("transaction status, type and provider search intersect before summing kwacha", () => {
  const row = {
    _id: "txn",
    reference: "MATCH",
    status: "successful",
    type: "collection",
    mobileMoneyProvider: "mtn",
    paymentMethod: "mobile_money",
    amount: 123.45,
    gatewayFee: 1.25,
    initiatedAt: 1,
    orderId: "abc",
  };
  const items = [
    row,
    ...[{ status: "failed" }, { type: "transfer" }, { mobileMoneyProvider: "airtel" }].map((change) => ({
      ...row,
      ...change,
      reference: "OTHER",
    })),
  ];
  const { html } = render(
    "transactions",
    {
      "transactions:listTransactionsForAdmin": {
        items,
        counts: { all: 4, successful: 3 },
        typeCounts: { all: 4, collection: 3 },
      },
    },
    "q=+MTN+&status=successful&type=collection",
  );
  assert.match(html, /MATCH/);
  assert.doesNotMatch(html, /OTHER/);
  assert.equal(html.split("K 123.45").length, 3);
  assert.match(html, /K 1\.25/);
  assert.match(html, /href="\/orders\/abc"/);
});

test("orders and disputed escrow use major units and search buyer email", () => {
  const row = {
    _id: "abc",
    orderId: "abc",
    orderNumber: "101",
    status: "disputed",
    buyerEmail: "sample@example.invalid",
    totalAmount: 45.67,
    grossAmount: 45.67,
    platformFee: 2,
    createdAt: 1,
  };
  const result = {
    items: [row],
    counts: { all: 1, disputed: 1, held: 0, paid: 0, processing: 0, shipped: 0, delivered: 0 },
  };
  for (const kind of ["orders", "escrow"]) {
    const { html } = render(
      kind,
      { "orders:listOrdersForAdmin": result, "escrow:listEscrowsForAdmin": result },
      "q=SAMPLE",
    );
    assert.equal(html.split("K 45.67").length, 3);
    assert.match(html, /href="\/orders\/abc"/);
  }
});

test("dashboard distinguishes unavailable profit from zero and displays kwacha", () => {
  const { html } = render("summary", {
    "transactions:getPlatformFinancialSummary": {
      completeness: { complete: false, fees: false },
      review: { pendingEscrows: 1 },
      netPlatformProfit: null,
      totalGrossReceived: 145.67,
      heldInEscrow: 100,
      refundedToBuyers: 0,
    },
    "transactions:getTransactionStats": { total: 1, totalVolume: 13.59, byPaymentMethod: {} },
  });
  assert.match(html, /K 145\.67/);
  assert.match(html, /K 13\.59/);
  assert.match(html, />Unavailable</);
  assert.match(html, /Provider fees are unknown/);
  assert.match(html, /remain in custody/);
});

test("external search changes update the mounted admin search field", async () => {
  const list = { items: [], counts: { all: 0, held: 0, disputed: 0 } };
  const { Page, params } = setup("escrow", { "escrow:listEscrowsForAdmin": list }, "q=first");
  const root = mountUnderConvex(createFakeConvexClient());
  const doc = window.document;
  const create = doc.createElement.bind(doc);
  let input: HTMLInputElement | undefined;
  doc.createElement = (tag: string) => {
    const node = create(tag);
    if (tag === "select") Object.assign(node, { options: [] });
    if (tag === "input") input = node as HTMLInputElement;
    return node;
  };
  try {
    await root.render(createElement(Page));
    assert.equal(input?.value, "first");
    params.set("q", "Next Order");
    await root.render(createElement(Page));
    assert.equal(input?.value, "Next Order");
    params.delete("q");
    await root.render(createElement(Page));
    assert.equal(input?.value, "");
  } finally {
    doc.createElement = create;
    await root.unmount();
  }
});
