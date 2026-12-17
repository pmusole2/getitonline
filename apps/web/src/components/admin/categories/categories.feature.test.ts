import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
} from "../../../../../../tests/support/componentHarness";
import { createCtx, createDb, handlerOf } from "../../../../../../tests/support/convexFakeDb";
import * as api from "../../../../../../convex/categories";
import { denialMessage } from "../../../../../../convex/lib/auth";
import { hierarchy, parentOptions, type Category } from "./hierarchy";

const src = fileURLToPath(new URL("../../../", import.meta.url));
const categories = ["Tools", "Drills", "Cordless"].map((name, i, names) => ({
  name,
  _id: name,
  slug: name.toLowerCase(),
  parentId: names[i - 1],
  sortOrder: i,
  isActive: true,
})) as Category[];

function setup() {
  const controls = createControls();
  controls.auth = { status: "ready", user: { _id: "admin", role: "admin" } };
  controls.queries["categories.getAllCategories"] = categories;
  const harness = createHarness({
    controls,
    aliases: { "@/": src },
    packages: {
      "@/hooks/useAccountAccess": { useAccountAccess: () => controls.auth },
      "@/hooks/useStorageUpload": { useStorageUpload: () => null },
    },
  });
  const page = harness.load(join(src, "app/(admin)/admin/categories/page.tsx")).default;
  return { controls, settle: harness.settle, render: () => harness.render(page) };
}

test("leaving an admin account removes data and stops requests", () => {
  const { controls, render } = setup();
  assert.match(textOf(render().tree), /Tools/);
  for (const role of ["moderator", "catalog_manager", "user"]) {
    controls.auth = { status: "ready", user: { _id: "other", role } };
    const { tree, queryCalls } = render();
    assert.deepEqual(queryCalls, []);
    assert.doesNotMatch(textOf(tree), /Tools|Add category/);
  }
  assert.deepEqual(controls.calls, []);
});

test("admin functions reject a moderator supplying an admin id", async () => {
  const ctx = createCtx(
    createDb({ users: [{ _id: "users|mod", clerkId: "mod", role: "moderator", isBanned: false }] }),
    "mod",
  );
  for (const fn of [
    api.getAllCategories,
    api.createCategory,
    api.updateCategory,
    api.deleteCategory,
    api.seedCategories,
  ]) {
    await assert.rejects(handlerOf(fn)(ctx, { adminId: "users|admin" }), {
      message: denialMessage("forbidden"),
    });
  }
});

test("no fourth level, self or descendants and parents with children stay locked", () => {
  const tree = hierarchy(categories);
  const parents = (current?: Category) => parentOptions(tree, current).map((row) => row.category.name);
  assert.deepEqual(parents(), ["Tools", "Drills"]);
  assert.deepEqual(parents(categories[0]), []);
  assert.deepEqual(parents(categories[1]), ["Tools"]);
  assert.deepEqual(parents(categories[2]), ["Tools", "Drills"]);
});

test("delete requires confirmation, locks synchronously and displays the refusal", async () => {
  for (const reason of ["products", "subcategories"]) {
    const { controls, render, settle } = setup();
    let calls = 0;
    controls.mutations["categories.deleteCategory"] = async () => {
      calls++;
      throw new Error("Cannot delete category with " + reason);
    };
    const click = findNodes(render().tree, (n) => n.props["aria-label"] === "Delete Tools")[0].props.onClick;
    assert(typeof click === "function");
    click();
    assert.equal(calls, 0);
    const submit = findNodes(render().tree, (n) => typeof n.props.onSubmit === "function")[0].props.onSubmit;
    assert(typeof submit === "function");
    const event = { preventDefault() {} };
    submit(event);
    submit(event);
    await settle();
    assert.equal(calls, 1);
    assert.ok(textOf(render().tree).includes("Cannot delete category with " + reason));
  }
});
