import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createProduct } from "../../../../../convex/products";
import { validateArgs } from "../../../../../tests/support/convexFakeActionCtx";
import { createCtx, createDb, handlerOf } from "../../../../../tests/support/convexFakeDb";
import { createControls, createHarness, findNodes, textOf } from "../../../../../tests/support/componentHarness";
import { csvTemplate, maxBytes, previewCsv, type Categories } from "./csv";

const categories = [
  {
    _id: "categories|1",
    name: "Electronics",
    slug: "tech",
    subcategories: [
      {
        _id: "categories|2",
        name: "Phones",
        slug: "phones",
        classifications: [{ _id: "categories|3", name: "Smartphones", slug: "smartphones" }],
      },
    ],
  },
] as Categories;
const [header, item] = csvTemplate.split("\n");
const three = [csvTemplate, item.replace("001", "002"), item.replace("001", "003")].join("\n");
const parse = (csv: string) => previewCsv(csv, categories);

test("template is a valid draft and server rejects matching product SKUs ignoring case", async () => {
  const { draft, errors } = parse(csvTemplate).rows[0];
  assert.deepEqual(errors, []);
  assert.equal(draft?.status, "draft");
  const checked = validateArgs(createProduct, draft, "createProduct");
  const db = createDb({
    users: [{ _id: "users|1", role: "user", clerkId: "actor" }],
    vendorProfiles: [{ _id: "vendorProfiles|1", ownerUserId: "users|1", status: "approved" }],
    products: [],
  });
  const create = handlerOf(createProduct);
  await create(createCtx(db, "actor"), checked);
  await assert.rejects(create(createCtx(db, "actor"), { ...draft, sku: "sku-001" }), /SKU already exists/);
});

test("spreadsheet numbers include blank records but exclude newlines inside quoted fields", () => {
  const data = item
    .replace("Electronics,Phones", "TECH,categories|2")
    .replace("Full description", '"One, ""two""\r\nthree"')
    .replace("https://example.com/1", "EXAMPLE.com/1");
  const { rows } = parse(["\uFEFF" + header, "", data, "", item.replace("001", "002")].join("\r\n"));
  assert.deepEqual(
    rows.map((r) => r.number),
    [3, 5],
  );
  assert.equal(rows[0].draft?.description, 'One, "two"\r\nthree');
  assert.equal(rows[0].draft?.images[0], "https://example.com/1.jpg");
});

test("malformed fields are reported together without truncation or fallback", () => {
  for (const [from, to, message] of [
    ["999,", "12abc,", "price"],
    ["999,", '"1,200",', "price"],
    [",10,", ",1.5,", "stock"],
    ["1199", "-10", "compare_at_price"],
    [",3,1.2", ",-1,1.2", "low_stock_threshold"],
    ["1.2", "NaN", "weight_kg"],
    [",20,", ",,", "length_cm"],
    ["new", "used", "condition"],
    ["seller:90", "seller:90d", "warranty"],
    ["seller:90", "other:2", "warranty"],
    ["Feature 5", "5|6|7|8|9|10|11", "features"],
    ["1.jpg", "1.jpg|a|b|c|d|e|f", "images"],
    ["https://", "javascript:", "URL"],
    ["https://", "ftp://", "URL"],
  ])
    assert.match(parse(csvTemplate.replace(from, to)).rows[0].errors.join(), new RegExp(message));
  assert.match(parse(csvTemplate + ",x").rows[0].errors.join(), /More cells/);
  assert.match(parse(csvTemplate.slice(0, -1)).rows[0].errors.join(), /Unclosed/);
  assert.match(parse("SKU," + csvTemplate).error!, /Duplicate/);
  assert.match(parse(header + ("\n" + item).repeat(101)).error!, /Too many/);
  assert.match(parse("a".repeat(maxBytes + 1)).error!, /MiB/);
  const rows = parse(csvTemplate + "\n" + item.replace("SKU-", "sku-").replace("Example Product,Example Brand", ",")).rows;
  assert.deepEqual(
    rows.map((r) => r.errors.length),
    [1, 3],
  );
});

function screen() {
  const controls = createControls();
  controls.auth = { status: "ready", user: { _id: "users|1", role: "user" } };
  controls.queries = { "vendors.getMyVendorProfile": { status: "approved" }, "categories.getCategoriesTree": categories };
  const src = fileURLToPath(new URL("../../", import.meta.url));
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    files: { [src + "hooks/useAccountAccess.ts"]: { useAccountAccess: () => controls.auth } },
  });
  const page = harness.load(src + "app/(main)/sell/import/page.tsx").default;
  const render = () => harness.render(page).tree;
  const paste = (value = three) => {
    const area = findNodes(render(), (n) => n.props.placeholder === "sku,title,brand,…")[0];
    (area.props.onChange as (event: unknown) => void)({ target: { value } });
  };
  const click = (label: string) =>
    findNodes(render(), (n) => textOf(n.children) === label && !!n.props.onClick)[0].props.onClick as () => Promise<void>;
  return { controls, render, paste, click };
}

test("buyer and suspended vendor cannot access importer or create on server", async () => {
  for (const vendor of [null, { status: "suspended" }]) {
    const { controls, render } = screen();
    controls.queries["vendors.getMyVendorProfile"] = vendor;
    assert.match(textOf(render()), /Listing Access Restricted/);
    const db = createDb({
      users: [{ _id: "users|1", role: "user", clerkId: "actor" }],
      vendorProfiles: vendor ? [{ ...vendor, _id: "vendorProfiles|1", ownerUserId: "users|1" }] : [],
    });
    await assert.rejects(handlerOf(createProduct)(createCtx(db, "actor"), parse(csvTemplate).rows[0].draft), /Only approved vendors/);
  }
});

test("double submit, stop on failure, continue untried rows only and explicit retry", async () => {
  for (const unknown of [false, true]) {
    const { controls, paste, click, render } = screen();
    const calls: string[] = [];
    controls.mutations["products.createProduct"] = async (args) => {
      const { sku, status } = args as { sku: string; status: string };
      assert.equal(status, "draft");
      calls.push(sku);
      if (calls.length === 2) throw new Error(unknown ? "Connection lost" : "[CONVEX M(products:createProduct)] Server Error");
      return "products|" + calls.length;
    };
    paste(three.replace("999,", "bad,"));
    await click("Create drafts")();
    assert.deepEqual(calls, [] as string[]);
    paste();
    const submit = click("Create drafts");
    await Promise.all([submit(), submit()]);
    assert.match(textOf(render()), unknown ? /Unknown/ : /Failed/);
    assert.match(textOf(render()), /Not tried/);
    assert.ok(findNodes(render(), (n) => n.props.href === "/sell/products|1/edit").length);
    await click("Continue untried rows")();
    assert.deepEqual(calls, ["SKU-001", "SKU-002", "SKU-003"]);
    if (!unknown) {
      await click("Retry row 3")();
      assert.match(textOf(render()), /3 of 3 drafts created/);
    }
  }
});

test("account switch drops previous CSV and stops the queue after the outstanding request", async () => {
  const { controls, paste, click, render } = screen();
  let writes = 0;
  controls.mutations["products.createProduct"] = async () => "id" + ++writes;
  paste();
  const pending = click("Create drafts")();
  controls.auth.user = { _id: "users|2", role: "user" };
  render();
  await pending;
  assert.equal(writes, 1);
  assert.doesNotMatch(textOf(render()), /SKU-001|Created/);
});
