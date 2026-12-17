import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  findNodes,
} from "../../../../tests/support/componentHarness";
import { ROUTES } from "./constants";

const src = fileURLToPath(new URL("../", import.meta.url));
const files = readdirSync(src, { recursive: true, encoding: "utf8" });
const pages = files
  .filter((file) => /^app\/(?:.*\/)?page\.[jt]sx?$/.test(file))
  .map((file) =>
    file
      .split("/")
      .slice(1, -1)
      .filter((part) => !part.startsWith("(")),
  );

function hasPage(target: string) {
  const parts = target.split(/[?#]/)[0].replace(/\/$/, "").split("/").slice(1);
  return (
    target.startsWith("/") &&
    pages.some((page) => {
      for (const [index, segment] of page.entries()) {
        if (segment.startsWith("[[...")) return true;
        if (!parts[index]) return false;
        if (segment.startsWith("[...")) return true;
        if (!segment.startsWith("[") && segment !== parts[index]) return false;
      }
      return parts.length === page.length;
    })
  );
}

test("web routes and literal navigation targets have pages", () => {
  const routes = new Map<string, string>();
  const broken: string[] = [];
  for (const [name, route] of Object.entries(ROUTES)) {
    const target = typeof route === "function" ? route("sample") : route;
    routes.set(name, target);
    if (!hasPage(target)) broken.push(`ROUTES.${name}: ${target}`);
  }

  // Include JSX attributes and menu objects. Substitute one segment for dynamic IDs.
  const links =
    /(?:\bhref\s*(?:=\s*\{?|:)|\b(?:router\.(?:push|replace)|redirect)\s*\()\s*(["'`])([^"'\x60]*)\1/g;
  for (const file of files.filter(
    (name) => /\.[jt]sx?$/.test(name) && !name.includes(".test."),
  )) {
    const source = readFileSync(join(src, file), "utf8");
    for (const [, , literal] of source.matchAll(links)) {
      const target = literal.replace(
        /\$\{([^}]+)\}/g,
        (_, expression: string) =>
          routes.get(expression.replace(/^ROUTES\./, "").split("(")[0]) ??
          "sample",
      );
      if (target === "#" || (/^\/(?!\/)/.test(target) && !hasPage(target))) {
        broken.push(`${file}: ${literal}`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test("sidebar logo, menu and store link match the staff role", () => {
  const harness = createHarness({
    controls: createControls(),
    aliases: { "@/": src },
  });
  const { AdminSidebar } = harness.load(
    join(src, "components/admin/layout/AdminSidebar.tsx"),
  );
  function links(role: string) {
    const { tree } = harness.render(AdminSidebar, { role });
    return findNodes(tree, (node) => typeof node.props.href === "string").map(
      (node) => node.props.href,
    );
  }
  const queue = "/admin/products/review";
  assert.deepEqual(links("admin"), [
    "/admin",
    "/admin",
    "/admin/orders",
    "/admin/transactions",
    "/admin/escrow",
    "/admin/users",
    "/admin/vendors",
    queue,
    "/admin/disputes",
    "/admin/delivery",
    "/admin/promotions",
    "/admin/categories",
    "/",
  ]);
  assert.deepEqual(links("moderator"), ["/admin", "/admin", queue, "/admin/disputes", "/"]);
});
