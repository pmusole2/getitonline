import assert from "node:assert/strict";
import test from "node:test";
import { recordAiConsent } from "../../../../packages/shared/src/index";
import { acceptAiConsent, decideAiConsent, isAiConsentAllowed, revokeAiConsent } from "./aiConsentGate";

test("the gate and request require the disclosure shown, including after revoke", async () => {
  const subject = "account:a";
  const data = new Map<string, string>();
  const store = {
    async getItem(key: string) {
      return data.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
  async function check(feature: "dispute" | "listing_moderation" | "image_search", allowed: boolean) {
    assert.equal(await decideAiConsent(store, subject, feature), allowed ? "allowed" : "prompt");
    assert.equal(await isAiConsentAllowed(store, subject, feature), allowed);
  }
  await recordAiConsent(store, subject);
  await check("image_search", false);
  await acceptAiConsent(store, subject, "image_search");
  await check("image_search", true);
  await check("dispute", false);
  await check("listing_moderation", false);
  await acceptAiConsent(store, subject, "dispute");
  await check("listing_moderation", true);
  await check("dispute", true);
  await revokeAiConsent(store, subject);
  await check("image_search", false);
  await check("dispute", false);
  store.setItem = async () => {
    throw Error("quota");
  };
  await acceptAiConsent(store, subject, "listing_moderation");
  await check("listing_moderation", true);
  await check("dispute", false);
  await revokeAiConsent(store, subject);
  await check("listing_moderation", false);
});
