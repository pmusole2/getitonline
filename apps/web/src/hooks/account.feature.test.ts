import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createControls,
  createHarness,
  findNodes,
  textOf,
  withFallback,
} from "../../../../tests/support/componentHarness";

const src = fileURLToPath(new URL("../", import.meta.url));
function setup() {
  const controls = createControls();
  controls.convexAuth = { isAuthenticated: true, isLoading: false };
  const calls: string[] = [];
  const check = {
    read: async (): Promise<unknown> => ({ walletMoney: false, paymentInProgress: false, openOrders: false }),
  };
  const clerk = {
    user: {
      id: "a",
      externalAccounts: [{ provider: "apple" }],
      delete: async () => {
        calls.push("delete");
      },
      update: async () => {
        calls.push("update");
      },
    },
    session: { id: "session", getToken: async () => "fixture" },
    signOut: async (_callback: unknown, { sessionId }: { sessionId: string }) => {
      calls.push(sessionId);
    },
    verify: async (): Promise<string | void> => {},
  };
  const user = { clerkId: "a", preferences: { themeMode: "dark" } };
  controls.queries = { "users.getUserByClerkId": user };
  const harness = createHarness({
    controls,
    effects: true,
    aliases: { "@/": src },
    files: {
      [resolve(src, "hooks/useAccountAccess.ts")]: { useAccountAccess: () => ({ user, status: "ready" }) },
      [resolve(src, "components/ui/alert-dialog.tsx")]: withFallback({}),
      [resolve(src, "components/ui/button.tsx")]: withFallback({}),
      [resolve(src, "components/ui/card.tsx")]: withFallback({}),
      [resolve(src, "components/ui/input.tsx")]: withFallback({}),
    },
    packages: {
      "convex/browser": {
        ConvexHttpClient: class {
          setAuth() {}
          query = () => check.read();
        },
      },
      "@clerk/nextjs": {
        useClerk: () => clerk,
        useAuth: () => ({ userId: clerk.user.id, isLoaded: true }),
        useReverification: (fn: (session: string) => Promise<string>) => async (session: string) => {
          const result = await clerk.verify();
          if (result !== undefined) return result;
          try {
            return await fn(session);
          } catch (error) {
            if (error !== "reverify") throw error;
            return fn(session);
          }
        },
      },
      "@clerk/nextjs/errors": { isReverificationCancelledError: (e: unknown) => e === "cancel" },
      "next-themes": withFallback({
        useTheme: () => ({ theme: "light", setTheme: (mode: string) => calls.push(mode) }),
      }),
      sonner: { toast: { success: () => {}, error: () => {} } },
    },
  });
  const render = (path: string, name = "default") =>
    harness.render(harness.load(resolve(src, path))[name], { id: "a" }).tree;
  const deletion = () => render("app/(main)/settings/DeleteAccount.tsx", "DeleteAccount");
  const confirm = () =>
    findNodes(deletion(), (n) => textOf(n.children) === "Delete" && !!n.props.onClick)[0].props
      .onClick as () => Promise<void>;
  return { check, calls, controls, clerk, harness, render, deletion, confirm };
}

test("delete only on confirmation, once, with cleanup after success", async (t) => {
  const { calls, confirm } = setup();
  Reflect.set(globalThis, "window", {
    localStorage: { removeItem: (key: string) => calls.push(key) },
    alert: (message: string) => calls.push(message),
    location: { replace: (path: string) => calls.push(path) },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "window");
  });
  const click = confirm();
  assert.equal(calls.length, 0);
  await Promise.all([click(), click()]);
  assert.equal(calls.filter((c) => c === "delete").length, 1);
  assert.equal(calls[0], "delete");
  assert.ok(calls.includes("gettitonline.aiConsent.account:a"));
  assert.ok(calls.includes("gettitonline.theme.a"));
  assert.equal(calls.at(-3), "session");
  assert.match(calls.at(-2)!, /revoke Apple access/);
  assert.equal(calls.at(-1), "/");
});

test("cancelled verification, switched identity and Clerk rejection never report success", async () => {
  for (const outcome of ["cancel", "switch", "session", "unexpected", "fail"]) {
    const { clerk, calls, confirm, deletion } = setup();
    clerk.verify = async () => {
      if (outcome === "cancel") throw "cancel";
      if (outcome === "session") clerk.session.id = "new";
      if (outcome === "unexpected") return "unknown";
      if (outcome === "switch") clerk.user.id = "b";
    };
    clerk.user.delete = async () => {
      calls.push("attempt");
      throw Error();
    };
    await confirm()();
    assert.deepEqual(calls, outcome === "fail" ? ["attempt"] : []);
    const result = deletion();
    if (outcome === "cancel") {
      assert.doesNotMatch(textOf(result), /Sign in again|Unable to delete/);
      assert.equal(findNodes(result, (n) => n.props.open === true).length, 0);
    } else assert.match(textOf(result), /Sign in again/);
  }
});

test("name goes to Clerk first, clearing a phone sends an empty string, a switch stops the save", async (t) => {
  const original = globalThis.FormData;
  Reflect.set(
    globalThis,
    "FormData",
    class {
      get(key: string) {
        return key === "phone" ? "  " : key;
      }
    },
  );
  t.after(() => {
    globalThis.FormData = original;
  });
  for (const switched of [true, false]) {
    const { controls, clerk, render, calls } = setup();
    const form = findNodes(render("app/(main)/profile/edit/page.tsx"), (n) => n.name === "form")[0];
    const pending = Reflect.apply(form.props.onSubmit as () => Promise<void>, null, [
      { preventDefault() {} },
    ]);
    if (switched) clerk.user.id = "b";
    await pending;
    assert.deepEqual(calls, ["update"]);
    const saves = controls.calls.filter((c) => c.name === "mutation:users.updateProfile");
    assert.deepEqual(
      saves.map((s) => s.args[0]),
      switched ? [] : [{ firstName: "firstName", lastName: "lastName", phone: "" }],
    );
  }
});

test("theme hydration only reads matching profiles and a stale control cannot save", async () => {
  const { render, calls, clerk, harness, controls } = setup();
  const path = "providers/ThemeProvider.tsx";
  render(path, "ThemeProvider");
  assert.deepEqual(calls, ["dark"]);
  const hook = harness.load(resolve(src, path)).useAccountTheme as () => {
    setMode: (mode: string) => Promise<void>;
  };
  let setMode!: ReturnType<typeof hook>["setMode"];
  harness.render(function Probe() {
    setMode = hook().setMode;
    return null;
  });
  await setMode("system");
  clerk.user.id = "b";
  await setMode("light");
  render(path, "ThemeProvider");
  assert.deepEqual(calls, ["dark"]);
  assert.deepEqual(
    controls.calls.filter((c) => c.name.startsWith("mutation:")).map((c) => c.args[0]),
    [{ themeMode: "system" }],
  );
});

test("fresh deletion checks fail closed, including after reverification", async () => {
  for (const outcome of ["blocked", "error", "switch", "retry", "malformed"]) {
    const { check, clerk, calls, confirm, deletion } = setup();
    let reads = 0;
    check.read = async () => {
      reads++;
      if (outcome === "error") throw Error("missing query");
      if (outcome === "malformed") return {};
      if (outcome === "switch") clerk.user.id = "b";
      return {
        walletMoney: outcome === "blocked" || reads === 2,
        paymentInProgress: false,
        openOrders: false,
      };
    };
    if (outcome === "retry")
      clerk.user.delete = async () => {
        calls.push("attempt");
        throw "reverify";
      };
    await confirm()();
    assert.deepEqual(calls, outcome === "retry" ? ["attempt"] : []);
    assert.equal(reads, outcome === "retry" ? 2 : 1);
    const tree = deletion();
    if (outcome === "blocked" || outcome === "retry") {
      assert.match(textOf(tree), /You have money in your wallet/);
      assert.doesNotMatch(textOf(tree), /open orders/);
      assert.equal(findNodes(tree, (n) => textOf(n.children) === "Delete" && !!n.props.onClick).length, 0);
    } else assert.match(textOf(tree), outcome === "switch" ? /Sign in again/ : /Unable to delete/);
  }
});

test("a blocked retry clears the previous deletion check error", async () => {
  const { check, calls, confirm, deletion } = setup();
  check.read = async () => {
    throw Error("missing query");
  };
  await confirm()();
  assert.match(textOf(deletion()), /Unable to delete/);
  check.read = async () => ({ walletMoney: false, paymentInProgress: true, openOrders: false });
  await confirm()();
  const message = textOf(deletion());
  assert.match(message, /A payment or withdrawal is still in progress/);
  assert.doesNotMatch(message, /Unable to delete/);
  assert.deepEqual(calls, []);
});
