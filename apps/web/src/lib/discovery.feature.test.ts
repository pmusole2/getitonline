import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  withFallback,
  textOf,
  pressButton,
  findNodes,
} from "../../../../tests/support/componentHarness";
import * as shared from "../../../../packages/shared/src/index";
import * as consent from "../hooks/aiConsentGate";
import { filterParams, filterProducts, readFilters } from "./discovery";

const parse = (s: string) => readFilters(new URLSearchParams(s));
test("shareable search, invalid URL values and reversed bounds", () => {
  const form = new FormData();
  form.set("q", " USB & C ");
  form.set("brand", "A+B");
  form.set("min", "0");
  form.set("max", "2.5");
  form.set("delivery", "paid");
  form.set("condition", "new");
  form.set("sort", "popular");
  assert.deepEqual(parse(filterParams(form)), {
    q: "USB & C",
    brand: "A+B",
    minPrice: 0,
    maxPrice: 2.5,
    condition: "new",
    delivery: "paid",
    sort: "popular",
    province: undefined,
    invalid: false,
  });
  assert.deepEqual(
    parse("min=-1&max=Infinity&sort=constructor&condition=__proto__&delivery=no&province=no"),
    parse(""),
  );
  assert.ok(parse("min=1&max=0").invalid);
});
test("filters mixed shipping methods and sorts a copy of the loaded rows", () => {
  const row = {
    brand: "Example",
    price: 12,
    views: 2,
    condition: "new" as const,
    createdAt: 1,
    shippingOptions: [0, 1].map((price) => ({
      price,
      name: "",
      estimatedDays: "",
    })),
  };
  const second = {
    ...row,
    price: 8,
    views: 4,
    createdAt: 2,
    shippingOptions: [],
  };
  const rows = [row, second];
  for (const sort of ["popular", "newest", "price_asc"])
    assert.deepEqual(filterProducts(rows, parse("sort=" + sort)), [second, row]);
  for (const sort of ["relevance", "best_rated", "price_desc"])
    assert.deepEqual(filterProducts(rows, parse("sort=" + sort)), [row, second]);
  for (const delivery of ["free", "paid"])
    assert.deepEqual(filterProducts(rows, parse("brand=EX&delivery=" + delivery)), [row]);
  assert.deepEqual(filterProducts(rows, parse("condition=good")), []);
  assert.deepEqual(filterProducts(rows, parse("min=8&max=8")), [second]);
});

const src = fileURLToPath(new URL("../", import.meta.url));
const file = (name: string) => resolve(src, name);
test("recommendations require general consent, retire stale owners and never charge per cart edit", async (t) => {
  const values = new Map<string, string>();
  const win = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (k: string) => values.get(k),
      setItem: (k: string, v: string) => values.set(k, v),
      removeItem: (k: string) => values.delete(k),
    },
  });
  Object.defineProperty(globalThis, "window", {
    value: win,
    configurable: true,
  });
  t.after(() => Reflect.deleteProperty(globalThis, "window"));
  const controls = createControls();
  let account = "a";
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    packages: {
      "@gettitonline/shared": shared,
      "@clerk/nextjs": { useAuth: () => ({ userId: account }) },
    },
    files: {
      [file("hooks/aiConsentGate.ts")]: consent,
      [file("hooks/useAccountAccess.ts")]: {
        useAccountAccess: () => ({
          status: account ? "ready" : "signed-out",
          user: { _id: account, clerkId: account },
        }),
      },
      [file("components/product/ProductGrid.tsx")]: withFallback({}),
      [file("components/ui/button.tsx")]: withFallback({}),
      [file("components/ai/AiConsentDialog.tsx")]: withFallback({}),
    },
  });
  const panel = harness.load(file("components/ai/Recommendations.tsx")).Recommendations;
  const product = {
    _id: "p",
    status: "active",
    quantity: 1,
    sellerId: "seller",
  };
  controls.queries["products.getProductsByIds"] = [
    product,
    { ...product, _id: "sold", quantity: 0 },
    { ...product, _id: "hidden", status: "pending" },
    {
      ...product,
      _id: "v",
      variantCombinations: [{ status: "active", stock: 0 }],
    },
  ];
  const answer = {
    ok: true,
    source: "ai",
    productIds: ["p", "sold", "hidden", "v", "deleted"],
    reasoning: "A pick",
  };
  let calls = 0;
  let respond: (reply: unknown) => void = () => {};
  controls.actions["aiDiscovery.getRecommendations"] = async () => {
    calls++;
    return new Promise((done) => {
      respond = done;
    });
  };
  let quantity = 1;
  const render = () => harness.render(panel, quantity ? { items: [{ productId: "in", quantity }] } : {}).tree;
  async function settle() {
    render();
    await harness.settle();
    render();
    await harness.settle();
    return render();
  }
  await consent.acceptAiConsent(consent.browserStore, "account:a", "image_search");
  assert.match(textOf(await settle()), /Ask Pinkie/);
  assert.equal(calls, 0);
  await consent.acceptAiConsent(consent.browserStore, "account:a", "dispute");
  await settle();
  await settle();
  assert.equal(calls, 1);
  quantity++;
  await settle();
  respond(answer);
  assert.doesNotMatch(textOf(await settle()), /A pick/);
  quantity++;
  assert.ok(pressButton(await settle(), "Ask Pinkie", "onClick"));
  await harness.settle();
  await settle();
  assert.equal(calls, 2);
  respond(answer);
  const result = await settle();
  assert.deepEqual(findNodes(result, (n) => Array.isArray(n.props.products))[0]?.props.products, [product]);
  assert.ok(pressButton(result, "Refresh", "onClick"));
  await harness.settle();
  await settle();
  await consent.revokeAiConsent(consent.browserStore, "account:a");
  respond(answer);
  assert.match(textOf(await settle()), /Ask Pinkie/);
  quantity = 0;
  await consent.acceptAiConsent(consent.browserStore, "account:a", "dispute");
  await settle();
  assert.equal(calls, 4);
  account = "b";
  assert.doesNotMatch(textOf(render()), /A pick/);
  respond(answer);
  assert.match(textOf(await settle()), /Ask Pinkie/);
  controls.actions["aiDiscovery.getRecommendations"] = async () => {
    throw Error("offline");
  };
  await consent.acceptAiConsent(consent.browserStore, "account:b", "dispute");
  assert.match(textOf(await settle()), /Try Again/);
  account = "";
  quantity = 1;
  assert.match(textOf(render()), /Sign in/);
});

test("a changed search retires the pending photo result and submits supported filters to Convex", async (t) => {
  const controls = createControls();
  let params = "q=car&condition=good&min=1&max=5";
  let pushed = "";
  const h = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    packages: {
      "@gettitonline/shared": shared,
      "@clerk/nextjs": { useAuth: () => ({ userId: "a" }) },
      "next/navigation": {
        useSearchParams: () => new URLSearchParams(params),
        usePathname: () => "/search",
        useRouter: () => ({
          push: (url: string) => {
            pushed = url;
          },
        }),
      },
    },
    files: {
      [file("hooks/aiConsentGate.ts")]: {
        isAiConsentAllowed: async () => true,
        decideAiConsent: async () => "allowed",
        watchConsent: () => () => {},
      },
      [file("../../../packages/shared/src/ai/aiSearchImage.ts")]: {
        VisualSearchImageError: class extends Error {},
        assertVisualSearchFile: () => {},
        encodeVisualSearchImage: () => "data:image/jpeg;base64,AAAA",
      },
      [file("components/ui/input.tsx")]: withFallback({}),
      [file("components/ui/button.tsx")]: withFallback({}),
      [file("components/product/ProductGrid.tsx")]: withFallback({}),
      [file("components/ai/AiConsentDialog.tsx")]: withFallback({}),
    },
  });
  Object.defineProperty(globalThis, "Image", {
    value: class {
      onload = () => {};
      set src(url: string) {
        assert.ok(url);
        this.onload();
      }
    },
    configurable: true,
  });
  t.after(() => Reflect.deleteProperty(globalThis, "Image"));
  const component = h.load(file("components/product/Discovery.tsx")).Discovery;
  const render = () => h.render(component, { search: true });
  const first = render();
  assert.deepEqual(first.queryCalls.find((c) => c.name === "products.searchProducts")?.args, {
    query: "car",
    condition: "good",
    minPrice: 1,
    maxPrice: 5,
    limit: 50,
  });
  let release: () => void = () => assert.fail("no photo request");
  controls.actions["aiDiscovery.visualSearch"] = () =>
    new Promise((done) => {
      release = () => done({ ok: true, source: "ai", query: "old", terms: [] });
    });
  const photo = findNodes(first.tree, (n) => n.props.type === "file")[0];
  (photo.props.onChange as (event: unknown) => void)({ target: { files: [new Blob()] } });
  await h.settle();
  params = "q=updated";
  render();
  release();
  await h.settle();
  assert.equal(pushed, "");
});
