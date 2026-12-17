import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createRouteMatcher } from "@clerk/nextjs/server";
import { listVendorStoresForAdmin, listPublicStorefronts, reviewApplication } from "../../../../../convex/vendors";
import { getPlatformSettingsForAdmin, updatePlatformSettings } from "../../../../../convex/platform";
import { getAllUsers } from "../../../../../convex/users";
import { createCtx, createDb } from "../../../../../tests/support/convexFakeDb";
import { invokeFakeFunction } from "../../../../../tests/support/convexFakeActionCtx";
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
  type RenderedChild,
} from "../../../../../tests/support/componentHarness";

const src = fileURLToPath(new URL("../../", import.meta.url));
const adminId = "users|admin";
const vendorProfileId = "vendorProfiles|first";

test("moderator cannot read or edit stores using another admin's ID", async () => {
  const db = createDb({ users: [{ _id: "users|mod", clerkId: "mod", role: "moderator", isBanned: false }] });
  for (const [fn, args] of [
    [listVendorStoresForAdmin, { adminId }],
    [getAllUsers, {}],
    [getPlatformSettingsForAdmin, {}],
    [reviewApplication, { adminId, vendorProfileId, decision: "approved" }],
    [updatePlatformSettings, { adminId, companySellerUserId: adminId, companyDisplayName: "Store" }],
  ])
    await assert.rejects(invokeFakeFunction(fn, createCtx(db, "mod"), args), /Unauthorized/);
});

test("signed-out visitors can follow directory links but selling still requires sign-in", async () => {
  const harness = createHarness({
    controls: createControls(),
    packages: {
      "@clerk/nextjs/server": { createRouteMatcher, clerkMiddleware: (fn: unknown) => fn },
    },
  });
  const middleware = harness.load(src + "middleware.ts").default as (auth: object, request: object) => Promise<void>;
  const protectedPaths: string[] = [];
  for (const pathname of ["/stores", "/seller/abc", "/sell", "/sell/orders", "/admin/vendors"]) {
    await middleware({ protect: () => protectedPaths.push(pathname) }, { nextUrl: { pathname } });
  }
  assert.deepEqual(protectedPaths, ["/sell", "/sell/orders", "/admin/vendors"]);
});

test("directory uses only the public projection, searches descriptions and links to sellers", async () => {
  const db = createDb({
    users: [{ _id: "users|owner", totalSales: 3 }, { _id: adminId }],
    vendorProfiles: ["approved", "pending", "suspended", "changes_requested"].map((status) => ({
      _id: "vendorProfiles|" + status,
      ownerUserId: "users|owner",
      status,
      storeName: status,
      description: "Parts",
      contactEmail: "private",
      contactPhone: "private",
      reviewNotes: "private",
      address: { city: "private" },
    })),
    platformSettings: [
      { _id: "platformSettings|settings", key: "singleton", companySellerUserId: adminId, companyDisplayName: "Official" },
    ],
  });
  const stores = await invokeFakeFunction(listPublicStorefronts, createCtx(db, null), {});
  assert.doesNotMatch(JSON.stringify(stores), /private|contactEmail|reviewNotes|contactPhone|address/);
  const controls = createControls();
  controls.queries["vendors.listPublicStorefronts"] = stores;
  const harness = createHarness({ controls, aliases: { "@/": src } });
  const page = harness.load(src + "app/(main)/stores/page.tsx").default;
  const { tree, queryCalls } = harness.render(page);
  assert.deepEqual(
    queryCalls.map((c) => c.name),
    ["vendors.listPublicStorefronts"],
  );
  assert.deepEqual(
    findNodes(tree, (n) => !!n.props.href).map((n) => n.props.href),
    ["/seller/users|admin", "/seller/users|owner"],
  );
  change(tree, "PARTS");
  const result = textOf(harness.render(page).tree);
  assert.match(result, /approved/);
  assert.doesNotMatch(result, /Official Store/);
});

function change(tree: readonly RenderedChild[], value: string) {
  const input = findNodes(tree, (n) => typeof n.props.onChange === "function").at(-1)!;
  (input.props.onChange as (e: object) => void)({ target: { value } });
}

function setup(status: string) {
  const controls = createControls();
  controls.queries["vendors.listVendorStoresForAdmin"] = {
    counts: { all: 2, pending: status === "pending" ? 1 : 0 },
    items: [
      { vendorProfileId, storeName: "First", status, address: {} },
      { vendorProfileId: "vendorProfiles|second", storeName: "Second", status: "approved", address: {} },
    ],
  };
  const harness = createHarness({ controls, aliases: { "@/": src }, effects: true });
  const page = harness.load(src + "components/admin/StoreManagement.tsx").StoreManagement;
  const render = () => harness.render(page, { adminId }).tree;
  const button = (label: string) =>
    findNodes(render(), (n) => typeof n.props.onClick === "function" && textOf(n.children) === label)[0]?.props.onClick as
      | (() => void)
      | undefined;
  return { controls, render, button };
}

test("review actions follow mobile status rules and pending takes priority", () => {
  for (const [status, expected] of Object.entries({
    pending: ["Approve", "Request Changes", "Suspend"],
    approved: ["Request Changes", "Suspend"],
    changes_requested: ["Re-approve", "Suspend"],
    suspended: ["Re-approve"],
  })) {
    const { button } = setup(status);
    assert.equal(!!button("Second"), status !== "pending");
    button("First")!();
    assert.deepEqual(
      ["Approve", "Re-approve", "Request Changes", "Suspend"].filter((label) => button(label)),
      expected,
    );
  }
});

test("switching stores clears the note and invalidates stale handlers, even on double click", () => {
  const { controls, button, render } = setup("approved");
  button("First")!();
  change(render(), "first note");
  const stale = button("Request Changes")!;
  button("Second")!();
  const send = button("Request Changes")!;
  stale();
  send();
  send();
  assert.deepEqual(
    controls.calls.filter((c) => c.name.startsWith("mutation:")).map((c) => c.args[0]),
    [{ adminId, vendorProfileId: "vendorProfiles|second", decision: "changes_requested", reviewNotes: undefined }],
  );
});

test("searching for a company seller requires an explicit choice and saves it once", () => {
  const { controls, button, render } = setup("pending");
  controls.queries["platform.getPlatformSettingsForAdmin"] = {
    companyDisplayName: "Official",
    companySellerUserId: adminId,
  };
  controls.queries["users.getAllUsers"] = {
    items: [
      { _id: adminId, firstName: "Admin" },
      { _id: "users|new", firstName: "New" },
    ],
  };
  const choose = (name: string, value: string) => {
    const node = findNodes(render(), (n) => n.name === name && typeof n.props.onChange === "function")[0];
    (node.props.onChange as (e: object) => void)({ target: { value } });
  };
  const search = findNodes(render(), (n) => n.props.type === "search")[0];
  (search.props.onChange as (e: object) => void)({ target: { value: "New" } });
  button("Save storefront")!();
  assert.equal(controls.calls.length, 0);
  choose("select", "users|new");
  const save = button("Save storefront")!;
  save();
  save();
  assert.deepEqual(
    controls.calls.map((c) => c.args[0]),
    [{ adminId, companyDisplayName: "Official", companySellerUserId: "users|new" }],
  );
});
