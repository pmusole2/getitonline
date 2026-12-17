import type { Doc } from "../../../../../convex/_generated/dataModel";
import { ROUTES } from "../../lib/constants";

export type Notification = Doc<"notifications">;

// Notification data is v.any(). Only use single path segments with known routes.
function id(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value)
    ? value
    : undefined;
}

export function notificationTarget({
  type,
  data,
}: Pick<Notification, "type" | "data">): string | undefined {
  const disputeId = id(data?.disputeId);
  const dispute = disputeId && ROUTES.DISPUTE(disputeId);
  const orderId = id(data?.orderId);
  const productId = id(data?.productId);
  const conversationId = id(data?.conversationId);
  const order = orderId && ROUTES.ORDER(orderId);
  const product = productId && ROUTES.PRODUCT(productId);
  const chat = conversationId && ROUTES.CONVERSATION(conversationId);
  switch (type) {
    case "order_placed":
    case "order_status_update":
    case "delivery_update":
    case "return_update":
      return order;
    case "dispute_update":
      return dispute ?? order;
    case "new_message":
      return chat ?? dispute ?? order;
    case "new_review":
    case "product_sold":
      return order ?? product;
    case "payment_received":
    case "payment_failed":
    case "funds_released":
      return order ?? ROUTES.WALLET;
    case "wallet_credit":
    case "wallet_debit":
    case "withdrawal_initiated":
    case "withdrawal_completed":
    case "withdrawal_failed":
      return ROUTES.WALLET;
    case "product_submitted":
      return productId && `${ROUTES.ADMIN_LISTING_REVIEW}#listing-${productId}`;
    case "listing_approved":
    case "listing_rejected":
    case "listing_changes_requested":
    case "low_stock":
      return productId && `${ROUTES.SELL}#listing-${productId}`;
    case "cart_reminder":
      return ROUTES.CART;
    case "price_drop":
    case "product_recommendation":
    case "scarcity_alert":
    case "promo_code":
    case "flash_sale":
      return product;
    case "system":
      return (
        order ??
        chat ??
        product ??
        (id(data?.walletId) ? ROUTES.WALLET : undefined)
      );
  }
}
