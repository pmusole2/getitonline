import type { ChatAction, ChatTurn } from "@gettitonline/shared";
import { ROUTES } from "../../lib/constants";

const targets = new Map<string, string>([
  ["Browse", ROUTES.BROWSE],
  ["Orders", ROUTES.ORDERS],
]);

export function destination(action: ChatAction) {
  if (action.type === "navigate") return targets.get(action.payload.screen);
  if (action.type === "search" && action.payload.query.trim()) {
    return ROUTES.SEARCH + "?" + new URLSearchParams({ q: action.payload.query });
  }
}

const screens = new Map<string, string>([
  [ROUTES.HOME, "Home"],
  [ROUTES.BROWSE, "Browse"],
  [ROUTES.SEARCH, "Search"],
  [ROUTES.CART, "Cart"],
  [ROUTES.ORDERS, "Orders"],
  [ROUTES.SELL, "Sell"],
]);

export function pageContext(path: string) {
  const productId = path.split("/")[2];
  if (productId && path === ROUTES.PRODUCT(productId) && /^[a-z0-9]+$/.test(productId)) {
    return { currentScreen: "ProductDetail", productId };
  }
  const currentScreen = path.startsWith(ROUTES.BROWSE + "/") ? "CategoryProducts" : screens.get(path);
  return currentScreen ? { currentScreen } : null;
}

const prompts = new Map<string, string[]>([
  ["Home", ["Find trending products", "Show popular items", "Track my order", "Help with purchase"]],
  ["Browse", ["Filter by price", "Show new arrivals", "Find items near me", "Compare products"]],
  ["ProductDetail", ["Is this compatible?", "Shipping options?", "Ask about condition", "More photos"]],
  ["Cart", ["Checkout help", "Change shipping", "Apply discount", "Save for later"]],
  ["Orders", ["Track order", "Request refund", "Contact seller", "Leave review"]],
]);

export function suggestions(screen: string) {
  return prompts.get(screen) ?? prompts.get("Home")!;
}

// Keep server prompt code out of the browser. The feature test checks these against aiChatPolicy.
export const messageLength = 1000;
export function history(turns: ChatTurn[]) {
  return turns.slice(-20).map(({ role, content }) => ({ role, content: content.slice(0, 1000) }));
}
