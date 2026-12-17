import { ConvexHttpClient } from "convex/browser";
import type { FunctionReference } from "convex/server";

export const blockedTitle = "You can't delete your account yet";
export const deletionFailed =
  "Unable to delete your account. Sign in again and retry, or contact support.";

// Bind the request to the confirming session and bypass the React client's subscription cache.
export async function deletionReasons(
  url: string,
  session: {
    getToken(options: { template: string }): Promise<string | null>;
  },
  check: FunctionReference<
    "query",
    "public",
    Record<string, never>,
    { walletMoney: boolean; paymentInProgress: boolean; openOrders: boolean }
  >,
): Promise<string[]> {
  try {
    const token = await session.getToken({ template: "convex" });
    if (!token) throw Error(deletionFailed);
    const client = new ConvexHttpClient(url);
    client.setAuth(token);
    const { walletMoney, paymentInProgress, openOrders } = await client.query(
      check,
      {},
    );
    if (
      ![walletMoney, paymentInProgress, openOrders].every(
        (value) => typeof value === "boolean",
      )
    ) {
      throw Error(deletionFailed);
    }
    const reasons = [];
    if (walletMoney)
      reasons.push(
        "You have money in your wallet. Withdraw or spend it first.",
      );
    if (paymentInProgress)
      reasons.push("A payment or withdrawal is still in progress.");
    if (openOrders)
      reasons.push(
        "You have open orders, returns or disputes. Wait until they are finished.",
      );
    return reasons;
  } catch {
    throw Error(deletionFailed);
  }
}
