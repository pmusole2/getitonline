import assert from "node:assert/strict";
import test from "node:test";
import { checkoutPayerPhoneValid, detectProvider } from "@gettitonline/shared";
import {
  normalizePhone,
  normalizeOperator,
} from "../../../../convex/lib/providerOperationContracts";

test("web network guesses use accepted operators and never sanitize invalid payer input into a payment", () => {
  for (const [prefix, provider] of [
    ["096", "mtn"],
    ["+26077", "airtel"],
    ["76", "mtn"],
    ["097", "airtel"],
    ["095", "zamtel"],
    ["75", "zamtel"],
  ] as const) {
    const phone = prefix + "0000000";
    assert.equal(detectProvider(phone), normalizeOperator(provider));
    assert.equal(checkoutPayerPhoneValid(phone), true);
    assert.equal(normalizePhone(" " + phone + " "), phone);
    const malformed = phone + "-";
    assert.equal(detectProvider(malformed), provider);
    assert.equal(checkoutPayerPhoneValid(malformed), false);
    assert.throws(() => normalizePhone(malformed));
  }
});

test("unassigned network prefixes need a manual choice", () => {
  for (const prefix of ["50", "51", "94"])
    assert.equal(detectProvider(prefix + "0000000"), null);
});
