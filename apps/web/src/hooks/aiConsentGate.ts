import {
  aiConsentStorageKey,
  createAiConsentRecord,
  isAiConsentRecordForSubject,
  type AiSubject,
  type KeyValueStore,
} from "../../../../packages/shared/src/index";
import type { AiConsentFeature } from "../components/ai/AiConsentDialog";

export type AiConsentDecision = "allowed" | "prompt";
export const disclosures = ["dispute", "image_search", "listing_moderation"] as const;
const fallback = new WeakMap<KeyValueStore, Set<string>>();
const changes = "gettitonline-consent";
function keyFor(subject: AiSubject, feature: AiConsentFeature) {
  const base = aiConsentStorageKey(subject);
  return feature === "dispute" ? base : base + "." + feature;
}

// Only failed writes live in memory. Successful writes are always re-read, including after another tab revokes.
async function accepted(store: KeyValueStore, subject: AiSubject, feature: AiConsentFeature) {
  const key = keyFor(subject, feature);
  if (fallback.get(store)?.has(key)) return true;
  try {
    const record = JSON.parse((await store.getItem(key)) ?? "null");
    return record?.feature === feature && isAiConsentRecordForSubject(record, subject);
  } catch {
    return false;
  }
}

export async function decideAiConsent(
  store: KeyValueStore,
  subject: AiSubject,
  feature: AiConsentFeature = "dispute",
): Promise<AiConsentDecision> {
  return (await isAiConsentAllowed(store, subject, feature)) ? "allowed" : "prompt";
}

export async function isAiConsentAllowed(
  store: KeyValueStore,
  subject: AiSubject,
  feature: AiConsentFeature,
): Promise<boolean> {
  return (
    (await accepted(store, subject, "dispute")) ||
    (feature !== "dispute" && (await accepted(store, subject, feature)))
  );
}

export async function acceptAiConsent(
  store: KeyValueStore,
  subject: AiSubject,
  feature: AiConsentFeature,
) {
  const key = keyFor(subject, feature);
  try {
    await store.setItem(key, JSON.stringify({ ...createAiConsentRecord(subject), feature }));
    fallback.get(store)?.delete(key);
  } catch {
    const keys = fallback.get(store) ?? new Set<string>();
    keys.add(key);
    fallback.set(store, keys);
  }
  if (store === browserStore && typeof window !== "undefined") window.dispatchEvent?.(new Event(changes));
}

export const browserStore: KeyValueStore = {
  async getItem(key) {
    return window.localStorage.getItem(key);
  },
  async setItem(key, value) {
    window.localStorage.setItem(key, value);
  },
};

function forget(store: KeyValueStore, subject: AiSubject) {
  for (const feature of disclosures) fallback.get(store)?.delete(keyFor(subject, feature));
}

let channel: BroadcastChannel | undefined;
if (typeof window !== "undefined") {
  window.addEventListener?.("storage", ({ key, newValue }) => {
    if (key === null) fallback.delete(browserStore);
    else if (newValue === null) fallback.get(browserStore)?.delete(key);
  });
}
if (typeof window !== "undefined" && window.BroadcastChannel) {
  channel = new window.BroadcastChannel(changes);
  channel.onmessage = ({ data }) => {
    forget(browserStore, data);
    window.dispatchEvent(new Event(changes));
  };
}

export function watchConsent(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(changes, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(changes, refresh);
  };
}

export async function revokeAiConsent(store: KeyValueStore, subject: AiSubject) {
  forget(store, subject);
  for (const feature of disclosures) {
    const key = keyFor(subject, feature);
    try {
      if (store === browserStore) window.localStorage.removeItem(key);
      else await store.setItem(key, "");
    } catch {
      // Storage may be unavailable. Never retain a page-session grant.
    }
  }
  if (store === browserStore && typeof window !== "undefined") {
    channel?.postMessage(subject);
    window.dispatchEvent?.(new Event(changes));
  }
}
